import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { db } from "howl/server/db";
import { requireConsultantId, roleForConsultant } from "howl/server/api/authz";

/**
 * The administrator-only half of the Python service.
 *
 * `POST /settings` rewrites the provider, the model and the **base URL** for
 * every subsequent request, which is to say it decides where recordings and
 * transcripts are sent. It was reachable by any signed-in account: measured,
 * an account with no consultant profile — refused by every screen in the
 * product — got a 200 from it, and a 201 from `POST /rubric`.
 *
 * `require_admin` on the Python side is supposed to cover this, but it returns
 * early when `HOWLX_ADMIN_TOKEN` is unset, and that variable appears nowhere in
 * docker-compose.yml, so it cannot be set without editing the compose file. Its
 * own comment justifies the open default on the grounds that the service "is
 * only reachable through the web app's /backend/* rewrite" — true, and the
 * conclusion does not follow, because the rewrite was reachable by anyone with
 * an account and signup is public.
 *
 * So the gate lives here, where the role can actually be resolved, using the
 * same `roleForConsultant` the rest of the product uses. The Python token stays
 * as a second layer for anyone who does publish the service directly.
 */

export const runtime = "nodejs";

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

/**
 * What an administrator may reach. Explicit rather than "anything under
 * /backend", so a new Python endpoint is not administrator-reachable by
 * accident — the same deny-by-default the middleware now applies.
 */
const ALLOWED = [
  /^settings$/,
  /^test_provider$/,
  /^providers$/,
  // Reads a live backend's model list. Admin-only for the same reason
  // `settings` is: it accepts an arbitrary base URL and reports what answered.
  /^providers\/models$/,
  /^rubric$/,
  /^rubric\/preview$/,
  /^rubric\/deactivate$/,
  /^rubric\/\d+\/(validate|activate)$/,
];

async function proxy(request: Request, path: string[]): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { detail: "Authentication required" },
      { status: 401 },
    );
  }

  let role;
  try {
    const consultantId = await requireConsultantId(db, session.user.id);
    role = await roleForConsultant(db, consultantId);
  } catch {
    // No consultant profile is not an error here, it is an answer: this
    // account is not part of the organisation chart and administers nothing.
    return NextResponse.json(
      { detail: "Administrator access required" },
      { status: 403 },
    );
  }

  if (role !== "administrator") {
    return NextResponse.json(
      { detail: "Administrator access required" },
      { status: 403 },
    );
  }

  const target = path.join("/");
  if (!ALLOWED.some((pattern) => pattern.test(target))) {
    return NextResponse.json(
      { detail: `Not an administrable endpoint: ${target}` },
      { status: 404 },
    );
  }

  const search = new URL(request.url).search;
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.text();

  try {
    const upstream = await fetch(`${API_URL}/${target}${search}`, {
      method: request.method,
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(300_000),
    });

    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type":
          upstream.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Admin proxy to /${target} failed:`, detail);
    return NextResponse.json(
      { detail: `The analysis service is unreachable: ${detail}` },
      { status: 502 },
    );
  }
}

export async function GET(
  request: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return proxy(request, (await ctx.params).path);
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return proxy(request, (await ctx.params).path);
}
