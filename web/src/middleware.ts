import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Gates the FastAPI service.
 *
 * The Python service has no authentication of its own, and next.config.js
 * rewrites /backend/* onto it. That made every AI endpoint anonymously
 * reachable by anyone who could open port 5029.
 *
 * Requiring a session fixed the anonymous half and left the harder half open,
 * because **a session says who you are, not what you may see**. Measured: a
 * brand-new account with no consultant profile — one the application refuses on
 * every screen, `calls.getWorkspaceFile(4)` included, with "Your account is not
 * linked to a consultant profile" — could POST /backend/rag_chat with
 * `call_ids: ["4"]` and receive that call's verbatim transcript. Call ids are
 * sequential integers and signup is public, so that was every transcript in the
 * database to anyone who could reach the app. The same account could POST
 * /backend/settings, whose `base_url` decides where recordings are sent.
 *
 * So this is now an allowlist. Only the paths below reach the service through
 * the rewrite, and they are the ones where "is signed in" really is the whole
 * requirement. Everything else is served by a Node route under /api that can
 * do what the edge runtime cannot — resolve the caller against the database and
 * apply the same authorization rules the rest of the product uses:
 *
 *     /api/rag/*    authorizes every call id before retrieval runs
 *     /api/admin/*  requires an administrator
 *
 * Deny-by-default is the point. A new Python endpoint is unreachable from a
 * browser until someone decides what may reach it, which is the opposite of
 * the previous arrangement, where a new endpoint was public to every account
 * the moment it was registered.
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
