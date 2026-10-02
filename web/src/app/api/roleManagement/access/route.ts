import { NextResponse } from "next/server";
import { withTransaction } from "@/lib/database";
import { auth } from "@/server/auth";
import { getUserRoleFromDb } from "@/app/api/roles/utils";
import type {
  UserTableData,
  UserUpdateData,
} from "@/app/utils/types/roleManagementType";

/**
 * A refusal the operator can act on, as opposed to something that went wrong.
 * Both used to come back as `500 Error del servidor: …`, which reads as a bug
 * when it is actually the rule working.
 */
class ConflictError extends Error {}

// Actualizar el nivel de acceso de un usuario
export async function PUT(request: Request) {
  try {
    // Verificar autorización (solo administradores pueden modificar roles)
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    // Obtener rol del usuario actual
    const userRole = await getUserRoleFromDb(session.user.id);

    if (!userRole || userRole.role !== "administrator") {
      return NextResponse.json(
        {
          error:
            "Acceso denegado. Solo administradores pueden modificar roles.",
        },
        { status: 403 },
      );
    }

    // Obtener datos de la solicitud
    const updateData: UserUpdateData = await request.json();

    // Validar los datos recibidos
    if (!updateData.userId || !updateData.accessLevel) {
      return NextResponse.json(
        { error: "Datos incompletos. Se requiere userId y accessLevel." },
        { status: 400 },
      );
    }

    // Everything from here to the response is one transaction, on one
    // connection (lib/database.ts). It used to send BEGIN, the statements and
    // COMMIT through `query()`, which borrows a fresh pooled connection for
    // each, so there was no transaction: a failure halfway through left the
    // earlier statements committed, e.g. a user stripped of every role and
    // never given the new one. The last-administrator check runs inside it
    // too, so it reads the same state the writes change.
    const { user, consultantId } = await withTransaction(async (query) => {
      // Last-administrator guard.
      //
      // Nothing stopped an administrator selecting "Consultor" on their own
      // row. On the seeded database the only administration row is the
      // caller's own, so one click revoked /roles, /clients and /ai for
      // everybody, and the only way back was psql. Demotion is refused
      // whenever it would leave the organisation with no administrator.
      if (updateData.accessLevel !== "administrator") {
        const targetConsultant = await query(
          "SELECT id FROM consultant WHERE user_id = $1",
          [updateData.userId],
        );
        const targetConsultantId = targetConsultant[0]?.id as
          | number
          | undefined;

        if (targetConsultantId !== undefined) {
          const isAdmin = await query(
            "SELECT 1 FROM administration WHERE administrator_id = $1 LIMIT 1",
            [targetConsultantId],
          );

          if (isAdmin.length > 0) {
            const remaining = await query(
              "SELECT COUNT(DISTINCT administrator_id)::int AS n FROM administration WHERE administrator_id <> $1",
              [targetConsultantId],
            );

            if ((remaining[0]?.n ?? 0) === 0) {
              throw new ConflictError(
                "No se puede quitar el rol de administrador: es el último administrador. Asigna otro administrador primero.",
              );
            }
          }
        }
      }

      // 1. Verificar si el usuario existe
      const userExists = await query(
        'SELECT id, email, name FROM "User" WHERE id = $1',
        [updateData.userId],
      );

      if (userExists.length === 0) {
        throw new Error("Usuario no encontrado");
      }

      const user = userExists[0];

      // 2. Determinar si ya existe un registro de consultor para este usuario
      let consultantId = updateData.consultantId;

      if (!consultantId) {
        const consultantCheck = await query(
          "SELECT id FROM consultant WHERE user_id = $1",
          [updateData.userId],
        );

        if (consultantCheck.length > 0) {
          consultantId = consultantCheck[0]?.id ?? null;
        }
      }

      // 3. Si el nuevo rol no es "unassigned", asegurarse de que exista un registro de consultor
      if (updateData.accessLevel !== "unassigned") {
        if (!consultantId) {
          // Crear nuevo registro de consultor
          if (!user) {
            throw new Error("Usuario no encontrado o datos incompletos");
          }

          const nameparts = user.name?.split(" ") || ["", ""];
          const firstName = nameparts[0] || "";
          const lastName = nameparts.slice(1).join(" ") || "";

          const newConsultant = await query(
            "INSERT INTO consultant (firstname, lastname, email, user_id) VALUES ($1, $2, $3, $4) RETURNING id",
            [firstName, lastName, user.email, updateData.userId],
          );

          consultantId = newConsultant[0]?.id ?? null;
        }

        // 4. Eliminar roles anteriores para este consultor
        if (consultantId !== undefined) {
          // Was `AND administrated_id = 22` — a row id from the retired
          // production database — so demotion silently revoked nothing.
          await query(
            "DELETE FROM administration WHERE administrator_id = $1",
            [consultantId],
          );
        }
        if (consultantId !== undefined) {
          await query("DELETE FROM supervision WHERE supervisor_id = $1", [
            consultantId,
          ]);
        }

        // 5. Asignar nuevo rol
        if (updateData.accessLevel === "administrator") {
          // Self-referential, mirroring how the supervisor branch below writes
          // VALUES ($1, $1). The literal 22 pointed at a consultant that does
          // not exist here, so promotion failed the foreign key and 500'd.
          await query(
            "INSERT INTO administration (administrator_id, administrated_id) VALUES ($1, $1)",
            [consultantId!],
          );
        } else if (updateData.accessLevel === "supervisor") {
          await query(
            "INSERT INTO supervision (supervisor_id, supervised_id) VALUES ($1, $1)",
            [consultantId!],
          );

          // Si hay usuarios supervisados, agregarlos
          if (
            updateData.supervisedUsers &&
            updateData.supervisedUsers.length > 0
          ) {
            for (const supervisedId of updateData.supervisedUsers) {
              if (supervisedId !== consultantId) {
                await query(
                  "INSERT INTO supervision (supervisor_id, supervised_id) VALUES ($1, $2)",
                  [consultantId!, supervisedId],
                );
              }
            }
          }
        }
      } else if (consultantId) {
        // "No Asignado" never stuck: this deleted the grant rows but left the
        // `consultant` row, and getUserRoleFromDb resolves anyone holding one
        // as a consultant — so the dropdown snapped to "No Asignado" and
        // reverted to "Consultor" on the next load, with no error either way.
        // Unassigned means "not in the organisation chart", which is exactly
        // "no consultant row".
        //
        // calls.consultant_id is NOT NULL while its FK is ON DELETE SET NULL,
        // so deleting a consultant who owns calls raises 23502 with an opaque
        // message. Refuse first, and say why.
        const ownedCalls = await query(
          "SELECT COUNT(*)::int AS n FROM calls WHERE consultant_id = $1",
          [consultantId],
        );

        if ((ownedCalls[0]?.n ?? 0) > 0) {
          throw new ConflictError(
            `No se puede dejar sin asignar a este usuario: tiene ${ownedCalls[0]?.n} llamada(s) registradas. Reasigna o elimina esas llamadas primero.`,
          );
        }

        // administration and supervision both cascade from consultant, so the
        // grant rows go with it — including the ones where this consultant is
        // the SUPERVISED party, which an explicit DELETE here would miss.
        await query("DELETE FROM consultant WHERE id = $1", [consultantId]);
        // The row is gone; the response must not keep advertising its id.
        consultantId = undefined;
      }

      return { user, consultantId };
    });

    // Construir respuesta
    const userData: UserTableData = {
      id: updateData.userId,
      consultantId: consultantId,
      firstName: user?.name?.split(" ")[0] || "",
      lastName: user?.name?.split(" ").slice(1).join(" ") || "",
      email: user?.email,
      accessLevel: updateData.accessLevel,
      supervisedUsers: updateData.supervisedUsers,
    };

    return NextResponse.json(userData);
  } catch (error) {
    if (error instanceof ConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    console.error("Error al actualizar acceso de usuario:", error);
    return NextResponse.json(
      {
        error: `Error del servidor: ${error instanceof Error ? error.message : "Error desconocido"}`,
      },
      { status: 500 },
    );
  }
}
