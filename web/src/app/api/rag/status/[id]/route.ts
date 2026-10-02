import { NextResponse } from "next/server";
import { auth } from "@/server/auth";

/**
 * Poll a retrieval question started by `/api/rag/start`.
 *
 * The id is the uuid4 hex the tracker minted, and it is validated against that
 * shape before being interpolated into a URL — the same guard
 * `/api/analyze/status/[id]` uses, and for the same reason: a path segment
 * from a client that reaches an internal service is a request-forgery
 * primitive if it is allowed to contain a slash.
 *
 * Authorization happened at `/api/rag/start`, which refused any call the caller
 * could not read. What protects the *result* is that the id is 122 bits of
 * randomness held only by the client that started the question.
 */

export const runtime = "nodejs";

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  const { id } = await params;
  if (!/^[a-f0-9]{32}$/.test(id)) {
    return NextResponse.json(
      { detail: "Malformed request id" },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(`${API_URL}/rag_chat/status/${id}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });

    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { detail: `The analysis service is unreachable: ${detail}` },
      { status: 502 },
    );
  }
}
