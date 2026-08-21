// src/app/api/supervision/route.ts
import { query } from '@/lib/database';
import { auth } from '@/server/auth';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  try {
    console.log("Iniciando obtención de supervisados...");
    
    // Verificar autenticación
    const session = await auth();
    if (!session?.user?.id) {
      console.log("Usuario no autenticado");
      return NextResponse.json(
        { error: "Usuario no autenticado" },
        { status: 401 }
      );
    }

    // The `supervisor_id` query parameter used to be both the subject of the
    // role check AND the subject of the lookup, so the check only ever proved
    // that the id in the URL belongs to *some* supervisor — never that it
    // belongs to the caller. Any signed-in user could read any supervisor's
    // roster by incrementing it. The roster is the caller's own, resolved
    // from the session; the parameter is ignored.
    const consultantRow = await query(
      `SELECT id FROM consultant WHERE user_id = $1`,
      [session.user.id]
    );
    const supervisorId = consultantRow[0]?.id as number | undefined;

    if (supervisorId === undefined) {
      return NextResponse.json(
        { error: "Tu cuenta no está vinculada a un perfil de consultor" },
        { status: 403 }
      );
    }

    const roleResult = await query(
      `SELECT 1 FROM supervision WHERE supervisor_id = $1 
       UNION 
       SELECT 1 FROM administration WHERE administrator_id = $1`,
      [supervisorId]
    );

    if (roleResult.length === 0) {
      return NextResponse.json(
        { error: "No autorizado para ver esta información" },
        { status: 403 }
      );
    }

    // Obtener los consultores supervisados
    console.log("Consultando consultores supervisados...");
    const supervisedConsultants = await query(
      `SELECT supervised_id AS consultant_id FROM supervision 
       WHERE supervisor_id = $1`,
      [supervisorId]
    );
    console.log("Consultores supervisados:", supervisedConsultants);

    // Extraer solo los IDs de consultores
    const consultants = supervisedConsultants.map(item => item.consultant_id);
    console.log("IDs de consultores:", consultants);

    return NextResponse.json({ consultants });
  } catch (error) {
    console.error("Error al obtener consultores supervisados:", error);
    return NextResponse.json(
      { error: "Error del servidor interno", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}