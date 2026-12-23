import { TRPCError } from "@trpc/server";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/server/auth";
import { authorizeConsultantAccess } from "@/server/api/authz";
import { db } from "@/server/db";

/**
 * The per-call assistant, for a call that is saved in the database.
 *
 * A fresh analysis is answered by `/backend/chat` from the API's cache, keyed
 * by an unguessable id. A saved call has a sequential id, so who may ask about
 * it is decided here, by the same rule as every other read of a call, and the
 * API is handed the report and transcript rather than an id to look up.
 */

export const runtime = "nodejs";

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

const requestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(20_000),
      }),
    )
    .min(1)
    .max(200),
});

const NOT_FOUND = "Llamada no encontrada";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { detail: "Authentication required" },
      { status: 401 },
    );
  }

  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) {
    return NextResponse.json({ detail: NOT_FOUND }, { status: 404 });
  }

  const parsed = requestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json({ detail: parsed.error.issues }, { status: 400 });
  }

  let record;
  try {
    const call = await db.calls.findUnique({
      where: { id: Number(id) },
      include: { call_emotions: { include: { emotions: true } } },
    });
    if (!call) {
      return NextResponse.json({ detail: NOT_FOUND }, { status: 404 });
    }
    await authorizeConsultantAccess(db, session.user.id, call.consultant_id);

    record = {
      report_data: {
        feedback: call.feedback ?? "",
        keyTopics: call.main_ideas ?? [],
        emotions: call.call_emotions.map((link) => link.emotions.name),
        sentiment: call.sentiment_analysis ?? "",
        output: call.output ?? "",
        riskWords: call.risk_words ?? [],
        summary: call.summary ?? "",
        // The agent rating has no column, so it is unknown here.
        rating: "unknown",
        satisfaction: call.satisfaction ?? "unknown",
      },
      diarized_transcript: Array.isArray(call.diarized_transcript)
        ? call.diarized_transcript
        : [],
    };
  } catch (error) {
    if (error instanceof TRPCError && error.code === "FORBIDDEN") {
      return NextResponse.json({ detail: error.message }, { status: 403 });
    }
    console.error("Could not load a call for its assistant:", error);
    return NextResponse.json(
      { detail: "Could not load the call" },
      { status: 500 },
    );
  }

  try {
    const upstream = await fetch(`${API_URL}/chat/record`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record, messages: parsed.data.messages }),
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    console.error("The per-call assistant is unreachable:", error);
    return NextResponse.json(
      { detail: "The analysis service is unreachable" },
      { status: 502 },
    );
  }
}
