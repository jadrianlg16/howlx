import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { consultantIdForUser } from "@/server/api/authz";
import { NextResponse } from "next/server";

/**
 * Start an analysis and return an id to poll.
 *
 * Same reason `/api/analyze` exists rather than posting straight to
 * `/backend/upload`: Next buffers a middleware-matched request body and caps
 * its size, so an 11.6MB recording died with a socket hang up while a 32KB one
 * went through. This runs on the Node runtime, checks the session, and streams
 * the body onward server-side, so there is no size ceiling here either.
 *
 * The difference from `/api/analyze` is what comes back — an id, immediately,
 * instead of the caller holding a connection open for the whole analysis.
 */

export const runtime = "nodejs";

// Only the upload has to finish inside this request; the analysis outlives it.
export const maxDuration = 300;

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

const NOT_ACTIVATED =
  "Tu cuenta todavía no está activada: un administrador debe asignarte un rol antes de que puedas analizar llamadas.";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  // An analysis spends model quota, and only a member of the organisation
  // chart can save one. A new sign-up waits for an administrator to give it a
  // role before it can use any AI feature, this one included.
  if ((await consultantIdForUser(db, session.user.id)) === null) {
    return NextResponse.json({ error: NOT_ACTIVATED }, { status: 403 });
  }

  const contentType = request.headers.get("content-type");
  if (!contentType?.includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Expected a multipart/form-data upload" },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(`${API_URL}/upload/start`, {
      method: "POST",
      headers: { "content-type": contentType },
      body: request.body,
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const payload = await upstream.text();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: {
        "content-type":
          upstream.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("Could not start the analysis:", detail);
    return NextResponse.json(
      { error: "The analysis service is unreachable", detail },
      { status: 502 },
    );
  }
}
