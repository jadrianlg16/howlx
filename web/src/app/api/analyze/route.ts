import { auth } from "@/server/auth";
import { NextResponse } from "next/server";

/**
 * Authenticated upload path for call recordings.
 *
 * The browser used to POST straight to /backend/upload, which the Next
 * rewrite proxies to FastAPI. That works — until the route is covered by
 * middleware. Next buffers a middleware-matched request body and caps its
 * size, so an 11.6MB recording died with a socket hang up before it ever
 * reached the API, while a 32KB one went through.
 *
 * Rather than leave the upload endpoint ungated to keep large files working,
 * the browser posts here instead. This runs on the Node runtime, checks the
 * session, and streams the body onward server-side — a direct container-to-
 * container call that never touches the rewrite or middleware, so there is no
 * size ceiling.
 */

// Node, not edge: the edge runtime has its own body limits, and this needs
// next-auth's full session lookup.
export const runtime = "nodejs";

// Transcription of a long recording legitimately takes minutes.
export const maxDuration = 300;

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const contentType = request.headers.get("content-type");
  if (!contentType?.includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Expected a multipart/form-data upload" },
      { status: 400 },
    );
  }

  try {
    // The body is forwarded as a stream, so the recording is never held in
    // this process's memory in full.
    const upstream = await fetch(`${API_URL}/upload`, {
      method: "POST",
      headers: { "content-type": contentType },
      body: request.body,
      // Required by undici whenever a stream is used as the body.
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const payload = await upstream.text();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("Upload to the analysis API failed:", detail);
    return NextResponse.json(
      { error: "The analysis service is unreachable", detail },
      { status: 502 },
    );
  }
}
