import { NextResponse } from "next/server";
import { query } from "@/lib/database";
import { auth } from "@/server/auth";
import { getUserRoleFromDb } from "@/app/api/roles/utils";

// The consultants one supervisor supervises
export async function GET(request: Request) {
  try {
    // Signed in
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    // The caller's role
    const userRole = await getUserRoleFromDb(session.user.id);

    if (!userRole) {
      return NextResponse.json(
        { error: "No se pudo determinar el rol del usuario" },
        { status: 403 },
      );
    }

    // Administrators, or the supervisor asking about themself
    const url = new URL(request.url);
    const supervisorId = url.searchParams.get("supervisorId");

    if (!supervisorId) {
      return NextResponse.json(
        { error: "ID de supervisor no proporcionado" },
        { status: 400 },
      );
    }

    // Solo permitir a administradores o al mismo supervisor consultar
    const isOwnRecord =
      parseInt(userRole.consultantId, 10) === parseInt(supervisorId, 10);

    if (userRole.role !== "administrator" && !isOwnRecord) {
      return NextResponse.json(
        { error: "No tienes permiso para consultar estos datos" },
        { status: 403 },
      );
    }

    // The supervised consultants
    const supervised = (await query(
      `SELECT supervised_id 
       FROM supervision 
       WHERE supervisor_id = $1 AND supervised_id <> supervisor_id`,
      [supervisorId],
    )) as SupervisedRecord[];

    // Their ids only
    interface SupervisedRecord {
      supervised_id: number;
    }

    const supervisedIds = supervised.map((s) => s.supervised_id);

    return NextResponse.json({ supervisedUsers: supervisedIds });
  } catch (error) {
    console.error("Error al obtener consultores supervisados:", error);
    return NextResponse.json(
      { error: "Error del servidor al obtener consultores supervisados" },
      { status: 500 },
    );
  }
}
