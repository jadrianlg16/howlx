// src/app/api/call-logs/route.ts
import { query } from "@/lib/database";
import { auth } from "@/server/auth";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  try {
    // Verificar autenticación
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Usuario no autenticado" },
        { status: 401 },
      );
    }

    const userId = session.user.id;

    // Obtener el consultor ID del usuario actual
    const consultantResult = await query(
      `SELECT id FROM consultant WHERE user_id = $1`,
      [userId],
    );

    if (consultantResult.length === 0) {
      return NextResponse.json(
        { error: "Consultor no encontrado para este usuario" },
        { status: 404 },
      );
    }

    const consultantId = consultantResult[0]?.id ?? null;

    // Verificar si el usuario es administrador
    const isAdmin = await query(
      `SELECT 1 FROM administration WHERE administrator_id = $1`,
      [consultantId],
    );

    // Verificar si el usuario es supervisor
    const isSupervisor = await query(
      `SELECT 1 FROM supervision WHERE supervisor_id = $1`,
      [consultantId],
    );

    // Obtener parámetros de la URL
    const { searchParams } = new URL(request.url);
    const filterConsultantId = searchParams.get("consultant_id");

    // Construir la consulta SQL basada en el rol
    let sqlQuery = `
      SELECT 
        c.id,
        c.date as "callDate", 
        c.name as "tittle",
        c.main_ideas as "keyTopics",
        c.sentiment_analysis as "sentiment",
        c.output,
        c.risk_words as "riskWords",
        c.satisfaction,
        COALESCE(
          (SELECT array_agg(e.name ORDER BY e.name)
             FROM call_emotions ce
             JOIN emotions e ON e.id = ce.emotion_id
            WHERE ce.call_id = c.id),
          ARRAY[]::varchar[]
        ) AS emotions,
        cl.firstname as "clientFirstName",
        cl.lastname as "clientLastName",
        cl.firstname || ' ' || cl.lastname as client,
        co.name as "clientCompany",
        c.consultant_id,
        c.duration as time,
        c.type as category,
        CASE 
          WHEN c.satisfaction >= 7 THEN 'Positive'
          ELSE 'Negative'
        END AS rating,
        c.context,
        c.summary,
        c.feedback
      FROM calls c
      LEFT JOIN client cl ON c.client_id = cl.id
      LEFT JOIN company co ON cl.company_id = co.id
      WHERE 1=1
    `;

    const queryParams = [];
    let paramIndex = 1;

    // Aplicar filtros según el rol
    if (isAdmin.length > 0) {
      // Los administradores pueden ver todo
    } else if (isSupervisor.length > 0) {
      // Supervisores ven sus propias llamadas y las de sus supervisados

      // Obtener los consultores supervisados
      const supervisedIds = await query(
        `SELECT supervised_id FROM supervision WHERE supervisor_id = $1`,
        [consultantId],
      );

      if (supervisedIds.length > 0) {
        // Extraer los IDs de supervisados
        const supervisedConsultantIds = supervisedIds.map(
          (item) => item.supervised_id,
        );

        if (filterConsultantId) {
          // Si se proporciona un consultant_id específico, verificar que sea el propio o uno supervisado
          const filterId = parseInt(filterConsultantId);
          if (
            filterId === consultantId ||
            supervisedConsultantIds.includes(filterId)
          ) {
            sqlQuery += ` AND c.consultant_id = $${paramIndex++}`;
            queryParams.push(filterId);
          } else {
            // No tiene acceso a ese consultor
            return NextResponse.json(
              { error: "No autorizado para ver este consultor" },
              { status: 403 },
            );
          }
        } else {
          // Incluir llamadas propias y de supervisados
          sqlQuery += ` AND (c.consultant_id = $${paramIndex++} OR c.consultant_id = ANY($${paramIndex++}))`;
          queryParams.push(consultantId, supervisedConsultantIds);
        }
      } else {
        // Solo llamadas propias si no supervisa a nadie
        sqlQuery += ` AND c.consultant_id = $${paramIndex++}`;
        queryParams.push(consultantId);
      }
    } else {
      // Consultores solo ven sus propias llamadas
      sqlQuery += ` AND c.consultant_id = $${paramIndex++}`;
      queryParams.push(consultantId);
    }

    // Ordenar por fecha más reciente
    sqlQuery += ` ORDER BY c.date DESC`;

    // Ejecutar la consulta con los parámetros adecuados
    const logs = await query(sqlQuery, queryParams);

    // Transformar resultados para que coincidan con la estructura esperada por el frontend
    const transformedLogs = logs.map((log) => ({
      ...log,
      callDate: log.callDate
        ? new Date(log.callDate).toISOString().split("T")[0]
        : null,
      clientCompany: log.clientCompany || "No Company",
      // `calls.duration` is an integer count of SECONDS. Stringifying it
      // here is what let three screens print it raw as if it were minutes.
      time: Number(log.time) || 0,
    }));

    return NextResponse.json(transformedLogs);
  } catch (error) {
    console.error("Error al obtener logs de llamadas:", error);
    return NextResponse.json(
      {
        error: "Error del servidor interno",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
