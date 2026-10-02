import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { db } from "howl/server/db";
import { requireConsultantId, roleForConsultant } from "howl/server/api/authz";

/**
 * The administrator-only half of the Python service.
 *
 * `POST /settings` sets the provider, the model and the **base URL** for every
 * later request, which decides where recordings and transcripts are sent;
 * `POST /rubric` changes how every call is scored. Only an administrator may
 * reach them, and the role is resolved here, from the session and the
 * database, with the same `roleForConsultant` the rest of the product uses.
 *
 * The API's own `HOWLX_ADMIN_TOKEN` check is a second layer for anyone who
 * publishes the service directly. It is off unless that variable is set, and
 * docker-compose.yml does not pass it through.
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
