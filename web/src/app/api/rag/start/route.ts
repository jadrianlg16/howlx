import { NextResponse } from "next/server";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { auth } from "@/server/auth";
import { db } from "howl/server/db";
import { authorizeConsultantAccess } from "howl/server/api/authz";

/**
 * Start a retrieval question, having first established that the caller may
 * read every call in it.
 *
 * The Python service answers about whatever call ids it is handed; it has no
 * notion of who is asking, and adding one would mean a second implementation of
 * rules that already exist in `authz.ts`. So the check happens here, on the
 * side that knows: each id is resolved to its owning consultant and run through
 * `authorizeConsultantAccess`, the same function the workspace and the logs use.
 *
 * This replaces a direct browser call to `/backend/rag_chat/start`, which was
 * gated on a session existing and nothing else. An account with no consultant
 * profile at all could read any transcript by counting integers.
 */

export const runtime = "nodejs";

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

/**
 * Bounds the Python model does not impose. Twenty calls is four times what the
 * picker offers; a question is a question, not a document.
 */
const requestSchema = z.object({
  question: z.string().trim().min(1).max(2_000),
  call_ids: z
    .array(z.union([z.number().int().positive(), z.string()]))
    .min(1)
    .max(20),
});

/** Accepts `7`, `"7"` and the `"call-7"` form the UI has historically sent. */
function parseCallId(raw: number | string): number | null {
  if (typeof raw === "number")
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  const text = raw.trim().replace(/^call-/, "");
  if (!/^\d{1,9}$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? value : null;
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  let body;
  try {
    body = requestSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json(
      {
        detail:
          error instanceof z.ZodError ? error.issues : "Malformed request",
      },
      { status: 400 },
    );
  }

  const ids: number[] = [];
  for (const raw of body.call_ids) {
    const id = parseCallId(raw);
    if (id === null) {
      return NextResponse.json(
        { detail: `Invalid call id: ${String(raw)}` },
        { status: 400 },
      );
    }
    ids.push(id);
  }

  // Every id, before any of them reaches retrieval. Partial authorization is
  // not a thing: answering from the subset you may see, without saying so,
  // would silently change what the answer means.
  try {
    const calls = await db.calls.findMany({
      where: { id: { in: ids } },
      select: { id: true, consultant_id: true },
    });

    const found = new Map(calls.map((call) => [call.id, call.consultant_id]));
    for (const id of ids) {
      const owner = found.get(id);
      if (owner === undefined) {
        return NextResponse.json(
          { detail: `Call ${id} was not found.` },
          { status: 404 },
        );
      }
      await authorizeConsultantAccess(db, session.user.id, owner);
    }
  } catch (error) {
    if (error instanceof TRPCError && error.code === "FORBIDDEN") {
      return NextResponse.json({ detail: error.message }, { status: 403 });
    }
    console.error("Could not authorize a retrieval request:", error);
    return NextResponse.json(
      { detail: "Authorization check failed" },
      { status: 500 },
    );
  }

  try {
    const upstream = await fetch(`${API_URL}/rag_chat/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: body.question,
        call_ids: ids.map(String),
      }),
      signal: AbortSignal.timeout(60_000),
    });

    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("Could not start a retrieval question:", detail);
    return NextResponse.json(
      { detail: `The analysis service is unreachable: ${detail}` },
      { status: 502 },
    );
  }
}
