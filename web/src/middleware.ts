import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { contentSecurityPolicy, createNonce } from "howl/server/csp";
import { query } from "howl/lib/database";

/**
 * Two jobs, split by path: gating the FastAPI service under /backend, and
 * giving every page its Content-Security-Policy nonce.
 */
export async function middleware(request: NextRequest) {
  if (/^\/backend(\/|$)/.test(request.nextUrl.pathname)) {
    return gateBackend(request);
  }
  return withContentSecurityPolicy(request);
}

/**
 * A page response with a CSP that only this response's nonce satisfies.
 *
 * The policy goes on the request as well as the response: Next.js reads the
 * nonce from the request's header and stamps it on the scripts it renders.
 * That only happens when the page renders per request, which is why the root
 * layout opts out of static rendering.
 */
function withContentSecurityPolicy(request: NextRequest): NextResponse {
  const policy = contentSecurityPolicy(createNonce(), {
    development: process.env.NODE_ENV === "development",
  });

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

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

/**
 * The allowlisted paths that call a model, and so spend the organisation's
 * quota: the help assistant and the per-call assistant. They also need a
 * consultant profile, as every other AI feature does — a new sign-up waits
 * for an administrator to give it a role. `help/topics` and `providers` stay
 * open to any signed-in user; they are static.
 */
const SPENDS_QUOTA = [/^help\/ask$/, /^chat$/];

/** Whether *userId* is on the organisation chart (has a consultant row). */
async function hasConsultantProfile(userId: unknown): Promise<boolean> {
  if (typeof userId !== "string" || !userId) return false;
  const rows = await query(
    "SELECT 1 FROM consultant WHERE user_id = $1 LIMIT 1",
    [userId],
  );
  return rows.length > 0;
}

async function gateBackend(request: NextRequest): Promise<NextResponse> {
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
    if (
      SPENDS_QUOTA.some((pattern) => pattern.test(path)) &&
      !(await hasConsultantProfile(token.id ?? token.sub))
    ) {
      const message =
        "Tu cuenta todavía no está activada: un administrador debe asignarte un rol antes de que puedas usar el asistente.";
      return NextResponse.json(
        { error: message, detail: message },
        { status: 403 },
      );
    }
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
  // That is also why /api is left out of the page matcher below.
  matcher: [
    "/backend/:path*",
    {
      // Pages only: not API routes (JSON), not static files, which carry no
      // script to protect.
      source:
        "/((?!api/|_next/static|_next/image|favicon.ico|images/|fonts/).*)",
      // Prefetches fetch RSC data, not HTML, so they need no nonce.
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
