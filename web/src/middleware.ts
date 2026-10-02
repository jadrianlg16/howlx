import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Gates the FastAPI service.
 *
 * The Python service has no authentication of its own, and next.config.js
 * rewrites /backend/* onto it, so this decides what a browser can reach.
 *
 * A session says who someone is, not what they may see. Signup is public and
 * call ids are sequential, so letting any signed-in account through would let
 * an account with no consultant profile ask the retrieval endpoint for any
 * call's transcript, or point the settings endpoint's `base_url` somewhere
 * else. This is therefore an allowlist: only the paths below, where "is
 * signed in" really is the whole requirement, reach the service through the
 * rewrite. Everything else goes through a Node route under /api that resolves
 * the caller against the database and applies the same authorization rules as
 * the rest of the product:
 *
 *     /api/rag/*    authorizes every call id before retrieval runs
 *     /api/admin/*  requires an administrator
 *
 * Deny-by-default is the point: a new Python endpoint is unreachable from a
 * browser until someone decides who may call it.
 */

/**
 * Reachable through the rewrite by any signed-in user.
 *
 * - `help/*` answers from a written guide that ships with the image and holds
 *   no customer data.
 * - `providers` is a static description of which backends exist.
 * - `chat` is keyed by the uuid4 an upload returned, which is unguessable and
 *   which nothing enumerates; it is the assistant beside a call the user is
 *   already looking at.
 */
const ALLOWED = [/^help(\/|$)/, /^providers$/, /^chat$/];

export async function middleware(request: NextRequest) {
  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    // next-auth sets the __Secure- prefix over HTTPS; locally it does not.
    secureCookie: process.env.AUTH_URL?.startsWith("https://") ?? false,
  });

  // JSON rather than a redirect: everything under /backend is called with
  // fetch, and a 307 to a login page would surface as an HTML parse error
  // rather than an obvious 401.
  if (!token) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  const path = request.nextUrl.pathname.replace(/^\/backend\/?/, "");
  if (ALLOWED.some((pattern) => pattern.test(path))) {
    return NextResponse.next();
  }

  return NextResponse.json(
    {
      error:
        "This endpoint is not reachable directly. Retrieval goes through " +
        "/api/rag, and configuration through /api/admin, which authorize the " +
        "caller rather than only authenticating them.",
    },
    { status: 403 },
  );
}

export const config = {
  // Node rather than edge: next-auth's token decoding (jose) uses
  // CompressionStream, which the edge bundle does not support.
  runtime: "nodejs",
  // Note that large uploads do NOT come through here: Next buffers a
  // middleware-matched body and caps its size, so recordings go via
  // /api/analyze/start, which checks the session itself and streams onward.
  matcher: ["/backend/:path*"],
};
