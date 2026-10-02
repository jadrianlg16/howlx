import { NextResponse } from "next/server";
import { query } from "@/lib/database";
import { auth } from "@/server/auth";
import { getUserRoleFromDb } from "@/app/api/roles/utils";
import type {
  AccessLevel,
  UserTableData,
} from "@/app/utils/types/roleManagementType";

// Define an interface for the user data returned from the database query
interface UserQueryResult {
  id: string;
  name: string | null;
  email: string;
  consultant_id: number | null;
  firstname: string | null;
  lastname: string | null;
}

// Every user, with their role
export async function GET(_request: Request) {
  try {
    // Only administrators may list every user
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    // The caller's role
    const userRole = await getUserRoleFromDb(session.user.id);

    if (!userRole || userRole.role !== "administrator") {
      return NextResponse.json(
        {
          error:
            "Acceso denegado. Solo administradores pueden gestionar usuarios.",
        },
        { status: 403 },
      );
    }

    // Every user, with their consultant row if they have one
    const usersQuery = `
      SELECT 
        u.id, 
        u.name, 
        u.email,
        c.id as consultant_id,
        c.firstname,
        c.lastname
      FROM 
        "User" u
      LEFT JOIN 
        consultant c ON u.id = c.user_id
    `;

    const users = (await query(usersQuery)) as UserQueryResult[];

    // Each user's access level
    const usersWithRoles: UserTableData[] = await Promise.all(
      users.map(async (user: UserQueryResult) => {
        let accessLevel: AccessLevel = "unassigned";

        if (user.consultant_id) {
          // Administrator?
          const adminCheck = await query(
            `SELECT 1 FROM administration WHERE administrator_id = $1`,
            [user.consultant_id],
          );

          if (adminCheck.length > 0) {
            accessLevel = "administrator";
          } else {
            // Supervisor?
            const supervisorCheck = await query(
              `SELECT 1 FROM supervision WHERE supervisor_id = $1`,
              [user.consultant_id],
            );

            if (supervisorCheck.length > 0) {
              accessLevel = "supervisor";
            } else {
              accessLevel = "consultant";
            }
          }
        }

        return {
          id: user.id,
          consultantId: user.consultant_id,
          firstName: user.firstname || user.name?.split(" ")[0] || "",
          lastName: user.lastname || user.name?.split(" ")[1] || "",
          email: user.email,
          accessLevel,
        } as UserTableData;
      }),
    );

    return NextResponse.json(usersWithRoles);
  } catch (error) {
    console.error("Error al obtener usuarios:", error);
    return NextResponse.json(
      { error: "Error del servidor al obtener usuarios" },
      { status: 500 },
    );
  }
}
