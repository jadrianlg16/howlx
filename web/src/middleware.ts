import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Gates the FastAPI service behind a valid session.
 *
 * The Python service has no authentication of its own, and next.config.js
 * rewrites /backend/* onto it. That made every AI endpoint anonymously
 * reachable by anyone who could open port 5029 — including POST
 * /backend/rag_chat, which answers questions grounded in real call
 * transcripts, and GET /backend/settings.
 *
 * Doing it here rather than in each handler means the gate cannot be missed
 * when an endpoint is added to the Python side: the rewrite is the only way
 * in, and everything through it is checked.
 *
 * getToken verifies the JWT signature with AUTH_SECRET and runs on the edge
 * runtime, so this needs neither the Prisma adapter nor a database round trip.
 */
export async function middleware(request: NextRequest) {
  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    // next-auth sets the __Secure- prefix over HTTPS; locally it does not.
    secureCookie: process.env.AUTH_URL?.startsWith("https://") ?? false,
  });

  if (token) return NextResponse.next();

  // JSON rather than a redirect: everything under /backend is called with
  // fetch, and a 307 to a login page would surface as an HTML parse error
  // rather than an obvious 401.
  return NextResponse.json(
    { error: "Authentication required" },
    { status: 401 },
  );
}

export const config = {
  // Everything the browser reaches the Python service through. Note that
  // large uploads do NOT come through here: Next buffers a middleware-matched
  // body and caps its size, so recordings go via /api/analyze, which checks
  // the session itself and streams onward server-side.
  matcher: ["/backend/:path*"],
};
