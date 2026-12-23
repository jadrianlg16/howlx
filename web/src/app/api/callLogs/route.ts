import { TRPCError } from "@trpc/server";
import { NextResponse } from "next/server";
import { query } from "@/lib/database";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { readableConsultantIds } from "@/server/api/authz";

/**
 * Every saved call the caller may read, newest first, for the logs table and
 * the dashboards.
 *
 * Who may read what comes from `readableConsultantIds`, the same rule the
 * workspace, Client Insight and retrieval use: a consultant their own calls,
 * a supervisor theirs and their team's, an administrator everyone's. This
 * route used to re-derive that rule in its own SQL.
 *
 * `?consultant_id=` narrows the list to one consultant the caller may read;
 * any other id is a 403.
 */
export async function GET(request: Request) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Usuario no autenticado" },
        { status: 401 },
      );
    }

    let scope: "all" | number[];
    try {
      scope = await readableConsultantIds(db, session.user.id);
    } catch (error) {
      // No consultant profile. A 404, not a 403: the logs page reads it as
      // "this account is not activated yet" rather than as a failure.
      if (error instanceof TRPCError && error.code === "FORBIDDEN") {
        return NextResponse.json(
          { error: "Consultor no encontrado para este usuario" },
          { status: 404 },
        );
      }
      throw error;
    }

    // null means "everyone": only an administrator gets it.
    let consultantIds: number[] | null = scope === "all" ? null : scope;

    const filter = new URL(request.url).searchParams.get("consultant_id");
    if (filter !== null) {
      const id = Number(filter);
      if (
        !Number.isSafeInteger(id) ||
        (scope !== "all" && !scope.includes(id))
      ) {
        return NextResponse.json(
          { error: "No autorizado para ver este consultor" },
          { status: 403 },
        );
      }
      consultantIds = [id];
    }

    const logs = await query(
      `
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
      WHERE $1::int[] IS NULL OR c.consultant_id = ANY($1::int[])
      ORDER BY c.date DESC
      `,
      [consultantIds],
    );

    // The shape the logs table and the dashboards expect.
    const transformedLogs = logs.map((log) => ({
      ...log,
      callDate: log.callDate
        ? new Date(log.callDate).toISOString().split("T")[0]
        : null,
      clientCompany: log.clientCompany || "Sin empresa",
      // `calls.duration` is an integer count of SECONDS. Stringifying it
      // here is what let three screens print it raw as if it were minutes.
      time: Number(log.time) || 0,
    }));

    return NextResponse.json(transformedLogs);
  } catch (error) {
    console.error("Could not read the call logs:", error);
    return NextResponse.json(
      { error: "Error del servidor interno" },
      { status: 500 },
    );
  }
}
