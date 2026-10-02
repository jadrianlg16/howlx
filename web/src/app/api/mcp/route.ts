import { NextResponse } from "next/server";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "howl/server/db";
import { createCaller } from "howl/server/api/root";
import { bearerFrom, userIdForToken } from "howl/server/api/tokens";
import type { Session } from "next-auth";

/**
 * The bridge an MCP server talks to.
 *
 * The reason this endpoint exists — rather than the MCP server calling the
 * Python API directly — is that the Python service has no identity. Its CORS
 * list is empty and its only gate covers two settings endpoints; it was built
 * to be unreachable except through this app's `/backend/*` rewrite. Every real
 * authorization rule in the product (consultant, supervisor, administrator, who
 * supervises whom) lives in the tRPC layer and is resolved from a session.
 *
 * So a token resolves to a `User`, a tRPC caller is built carrying that user's
 * session, and every existing rule applies unchanged. Nothing is reimplemented.
 * A second copy of an authorization rule is a second thing to get wrong, and
 * this product already paid for that lesson once.
 *
 * It is also a *named* set of operations rather than a passthrough to the
 * whole router. A long-lived token that can reach every procedure — including
 * the admin mutations that rename companies and delete clients — is a much
 * larger thing to lose than one that can read calls and write a note.
 */

export const runtime = "nodejs";

/** Everything an MCP client may do. Not the router; a deliberate subset. */
const TOOLS = {
  whoami: z.object({}).default({}),
  list_calls: z.object({}).default({}),
  get_call: z.object({ call_id: z.number().int().positive() }),
  list_notes: z.object({ call_id: z.number().int().positive() }),
  add_note: z.object({
    call_id: z.number().int().positive(),
    body: z.string().trim().min(1).max(5000),
    anchor_seconds: z
      .number()
      .int()
      .min(0)
      .max(86_400)
      .nullable()
      .default(null),
  }),
  search_calls: z.object({
    question: z.string().trim().min(1).max(500),
    call_ids: z.array(z.number().int().positive()).min(1).max(20),
  }),
} as const;

type ToolName = keyof typeof TOOLS;

const requestSchema = z.object({
  tool: z.enum(Object.keys(TOOLS) as [ToolName, ...ToolName[]]),
  args: z.unknown().optional(),
});

/**
 * A session for a token holder.
 *
 * `protectedProcedure` and every authz helper read exactly `session.user.id`,
 * and the role is resolved from the database rather than from anything here —
 * so this carries no privilege of its own. It is an identity assertion, not a
 * grant.
 */
function sessionFor(userId: string): Session {
  return {
    user: { id: userId },
    expires: new Date(Date.now() + 60_000).toISOString(),
  } as Session;
}

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

export async function POST(request: Request) {
  const token = bearerFrom(request.headers);
  const userId = await userIdForToken(db, token);

  if (!userId) {
    return NextResponse.json(
      { error: "Invalid or revoked API token." },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
    );
  }

  let parsed;
  try {
    parsed = requestSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof z.ZodError ? error.issues : "Malformed request",
      },
      { status: 400 },
    );
  }

  const args = TOOLS[parsed.tool].safeParse(parsed.args ?? {});
  if (!args.success) {
    return NextResponse.json({ error: args.error.issues }, { status: 400 });
  }

  const trpc = createCaller({
    db,
    session: sessionFor(userId),
    headers: request.headers,
  });

  try {
    const result = await dispatch(parsed.tool, args.data, trpc, userId);
    return NextResponse.json({ result });
  } catch (error) {
    // A TRPCError carries the authorization verdict the rest of the app would
    // have given, and the MCP client should see that rather than a 500.
    if (error instanceof TRPCError) {
      const status =
        error.code === "FORBIDDEN"
          ? 403
          : error.code === "NOT_FOUND"
            ? 404
            : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error("MCP tool failed", parsed.tool, error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected error" },
      { status: 500 },
    );
  }
}

async function dispatch(
  tool: ToolName,
  args: Record<string, unknown>,
  trpc: ReturnType<typeof createCaller>,
  userId: string,
): Promise<unknown> {
  switch (tool) {
    case "whoami": {
      const user = await db.user.findUnique({
        where: { id: userId },
        select: { name: true, email: true },
      });
      const consultant = await db.consultant.findFirst({
        where: { user_id: userId },
        select: { id: true },
      });
      const [isAdmin, isSupervisor] = consultant
        ? await Promise.all([
            db.administration.findFirst({
              where: { administrator_id: consultant.id },
            }),
            db.supervision.findFirst({
              where: { supervisor_id: consultant.id },
            }),
          ])
        : [null, null];

      return {
        name: user?.name ?? null,
        email: user?.email ?? null,
        consultant_id: consultant?.id ?? null,
        role: !consultant
          ? "not linked to a consultant profile"
          : isAdmin
            ? "administrator"
            : isSupervisor
              ? "supervisor"
              : "consultant",
      };
    }

    case "list_calls":
      return trpc.calls.getRecentForWorkspace();

    case "get_call":
      return trpc.calls.getWorkspaceFile(args.call_id as number);

    case "list_notes":
      return trpc.notes.listForCall(args.call_id as number);

    case "add_note":
      return trpc.notes.create({
        callId: args.call_id as number,
        body: args.body as string,
        anchorSeconds: args.anchor_seconds as number | null,
      });

    case "search_calls": {
      // Authorized here rather than by the Python service, which has no notion
      // of who is asking: every id is checked through the same rule the UI
      // uses before any of them reach retrieval.
      const callIds = args.call_ids as number[];
      await Promise.all(callIds.map((id) => trpc.calls.getWorkspaceFile(id)));

      const response = await fetch(`${API_URL}/rag_chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: args.question as string,
          call_ids: callIds.map(String),
        }),
        signal: AbortSignal.timeout(180_000),
      });

      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: unknown }) => body?.detail)
          .catch(() => null);
        throw new Error(
          typeof detail === "string"
            ? detail
            : `Analysis service returned ${response.status}`,
        );
      }
      return response.json();
    }
  }
}
