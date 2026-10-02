import { auth } from "@/server/auth";
import { NextResponse } from "next/server";

/**
 * Where an analysis started by `/api/analyze/start` has got to.
 *
 * Sits alongside its sibling rather than going through the `/backend/*`
 * rewrite so that starting and polling are the same origin path and the same
 * session check — a poll that 401s halfway through a two-minute analysis is
 * indistinguishable, from the browser, from the analysis having died.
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

  // The id goes into a URL path: keep it to what the API actually mints
  // (uuid4().hex) rather than forwarding arbitrary segments.
  if (!/^[a-f0-9]{32}$/.test(id)) {
    return NextResponse.json(
      { error: "Malformed analysis id" },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(`${API_URL}/upload/status/${id}`, {
      // A poll must never be served from a cache; the whole point is that the
      // answer changes.
      cache: "no-store",
    });

    const payload = await upstream.text();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: {
        "content-type":
          upstream.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("Could not read the analysis status:", detail);
    return NextResponse.json(
      { error: "The analysis service is unreachable", detail },
      { status: 502 },
    );
  }
}
