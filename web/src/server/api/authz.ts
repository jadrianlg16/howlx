import { TRPCError } from "@trpc/server";
import type { PrismaClient } from "@prisma/client";

/**
 * Authorization helpers shared by the tRPC routers.
 *
 * `protectedProcedure` only asserts that a session exists. That is
 * authentication, not authorization: it does not establish *which* consultant
 * is calling, so any logged-in user could previously read any other
 * consultant's data simply by passing their id as an input.
 *
 * These resolve the caller's identity and role from the database instead of
 * trusting anything the client sent.
 */

export type UserRole = "administrator" | "supervisor" | "consultant";

/** The consultant row belonging to *userId*, or null if there isn't one. */
export async function consultantIdForUser(
  db: PrismaClient,
  userId: string,
): Promise<number | null> {
  const consultant = await db.consultant.findFirst({
    where: { user_id: userId },
    select: { id: true },
  });
  return consultant?.id ?? null;
}

/**
 * The caller's consultant id, or a 403.
 *
 * A signed-in user with no consultant row is a real state — `signup.signup`
 * creates the User but no consultant — and it means they are not part of the
 * organisation chart yet, so they can see nothing.
 */
export async function requireConsultantId(
  db: PrismaClient,
  userId: string,
): Promise<number> {
  const id = await consultantIdForUser(db, userId);
  if (id === null) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Your account is not linked to a consultant profile.",
    });
  }
  return id;
}

/**
 * Effective role, derived from the same join tables the REST handlers use
 * (`web/src/app/api/roles/utils.ts`): an administrator has a row in
 * `administration`, a supervisor in `supervision`.
 */
export async function roleForConsultant(
  db: PrismaClient,
  consultantId: number,
): Promise<UserRole> {
  const [isAdmin, isSupervisor] = await Promise.all([
    db.administration.findFirst({
      where: { administrator_id: consultantId },
      select: { administrator_id: true },
    }),
    db.supervision.findFirst({
      where: { supervisor_id: consultantId },
      select: { supervisor_id: true },
    }),
  ]);

  if (isAdmin) return "administrator";
  if (isSupervisor) return "supervisor";
  return "consultant";
}

/**
 * Assert the caller may act on behalf of *targetConsultantId*.
 *
 * Consultants may only reach their own data. Supervisors may also reach anyone
 * they supervise. Administrators may reach anyone. Returns the id so call
 * sites can use it directly.
 */
export async function authorizeConsultantAccess(
  db: PrismaClient,
  userId: string,
  targetConsultantId: number,
): Promise<number> {
  const callerId = await requireConsultantId(db, userId);
  if (callerId === targetConsultantId) return targetConsultantId;

  const role = await roleForConsultant(db, callerId);
  if (role === "administrator") return targetConsultantId;

  if (role === "supervisor") {
    const supervises = await db.supervision.findFirst({
      where: { supervisor_id: callerId, supervised_id: targetConsultantId },
      select: { supervised_id: true },
    });
    if (supervises) return targetConsultantId;
  }

  throw new TRPCError({
    code: "FORBIDDEN",
    message: "You do not have access to that consultant's data.",
  });
}
