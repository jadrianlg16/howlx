import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";
import { authorizeConsultantAccess, requireConsultantId } from "../authz";
import type { PrismaClient } from "@prisma/client";

/**
 * Notes on a call.
 *
 * Visibility follows the call, authorship gates writing: if you may read the
 * call you may read and add notes to it, but only the author may change or
 * remove their own. That is what makes a supervisor's coaching note useful
 * without letting them rewrite the consultant's.
 *
 * Every procedure resolves the caller from the session and re-checks the call,
 * rather than trusting a consultant id from the client — the same rule the
 * rest of the routers follow since the authorization holes were closed.
 */

/** Long enough for a paragraph of review, short enough not to be a document. */
const MAX_BODY_CHARS = 5_000;

const noteSelect = {
  id: true,
  call_id: true,
  consultant_id: true,
  body: true,
  anchor_seconds: true,
  created_at: true,
  updated_at: true,
  consultant: { select: { firstname: true, lastname: true } },
} as const;

type NoteRow = {
  id: number;
  call_id: number;
  consultant_id: number;
  body: string;
  anchor_seconds: number | null;
  created_at: Date;
  updated_at: Date;
  consultant: { firstname: string; lastname: string };
};

/** The wire shape. Dates go over as ISO strings, like every other boundary. */
const shape = (note: NoteRow, callerConsultantId: number) => ({
  id: note.id,
  callId: note.call_id,
  body: note.body,
  anchorSeconds: note.anchor_seconds,
  author: `${note.consultant.firstname} ${note.consultant.lastname}`.trim(),
  createdAt: note.created_at.toISOString(),
  updatedAt: note.updated_at.toISOString(),
  /** Whether *this* caller may edit it, so the UI doesn't have to guess. */
  isMine: note.consultant_id === callerConsultantId,
});

/** Assert the caller may see *callId*, and return the call's owner. */
async function authorizeCall(
  db: PrismaClient,
  userId: string,
  callId: number,
): Promise<void> {
  const call = await db.calls.findUnique({
    where: { id: callId },
    select: { consultant_id: true },
  });
  if (!call) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Llamada no encontrada",
    });
  }
  await authorizeConsultantAccess(db, userId, call.consultant_id);
}

/**
 * Assert the caller wrote *noteId*, and return it.
 *
 * Deliberately not `authorizeConsultantAccess`: an administrator may read
 * every note in the organisation, but editing someone else's note would put
 * words in their mouth under their name.
 */
async function authorizeAuthorship(
  db: PrismaClient,
  userId: string,
  noteId: number,
): Promise<{ callerConsultantId: number }> {
  const callerConsultantId = await requireConsultantId(db, userId);
  const note = await db.call_note.findUnique({
    where: { id: noteId },
    select: { consultant_id: true },
  });
  if (!note) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Nota no encontrada" });
  }
  if (note.consultant_id !== callerConsultantId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Solo puedes editar tus propias notas.",
    });
  }
  return { callerConsultantId };
}

export const notesRouter = createTRPCRouter({
  /** Every note on one call: pinned ones in playback order, then call-level. */
  listForCall: protectedProcedure
    .input(z.number().int().positive())
    .query(async ({ ctx, input }) => {
      await authorizeCall(ctx.db, ctx.session.user.id, input);
      const callerConsultantId = await requireConsultantId(
        ctx.db,
        ctx.session.user.id,
      );

      const notes = await ctx.db.call_note.findMany({
        where: { call_id: input },
        orderBy: [
          { anchor_seconds: { sort: "asc", nulls: "last" } },
          { id: "asc" },
        ],
        select: noteSelect,
      });

      return notes.map((note) => shape(note as NoteRow, callerConsultantId));
    }),

  create: protectedProcedure
    .input(
      z.object({
        callId: z.number().int().positive(),
        body: z.string().trim().min(1).max(MAX_BODY_CHARS),
        // Null is the call-level note. Bounded above by a day, which no call
        // reaches, so a bad client cannot store a nonsense offset.
        anchorSeconds: z
          .number()
          .int()
          .min(0)
          .max(86_400)
          .nullable()
          .default(null),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await authorizeCall(ctx.db, ctx.session.user.id, input.callId);
      const callerConsultantId = await requireConsultantId(
        ctx.db,
        ctx.session.user.id,
      );

      const note = await ctx.db.call_note.create({
        data: {
          call_id: input.callId,
          consultant_id: callerConsultantId,
          body: input.body,
          anchor_seconds: input.anchorSeconds,
        },
        select: noteSelect,
      });

      return shape(note as NoteRow, callerConsultantId);
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        body: z.string().trim().min(1).max(MAX_BODY_CHARS),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { callerConsultantId } = await authorizeAuthorship(
        ctx.db,
        ctx.session.user.id,
        input.id,
      );

      const note = await ctx.db.call_note.update({
        where: { id: input.id },
        data: { body: input.body, updated_at: new Date() },
        select: noteSelect,
      });

      return shape(note as NoteRow, callerConsultantId);
    }),

  remove: protectedProcedure
    .input(z.number().int().positive())
    .mutation(async ({ ctx, input }) => {
      await authorizeAuthorship(ctx.db, ctx.session.user.id, input);
      await ctx.db.call_note.delete({ where: { id: input } });
      return { id: input };
    }),
});
