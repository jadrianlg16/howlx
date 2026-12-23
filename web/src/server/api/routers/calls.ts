import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { callSchema } from "@/app/utils/schemas/callSchema";
import {
  createTRPCRouter,
  consultantProcedure,
  protectedProcedure,
} from "@/server/api/trpc";
import { authorizeConsultantAccess, consultantIdForUser } from "../authz";

export const callRouter = createTRPCRouter({
  /**
   * The caller's own saved calls, newest first, for the workspace sidebar.
   *
   * That sidebar was fed only from sessionStorage: capped at ten, wiped when
   * the tab closed, and completely blind to the database — a fresh login
   * showed an empty state next to a Logs page listing real calls, and the
   * stored diarized transcripts were unreachable from the one screen built to
   * display them.
   */
  getRecentForWorkspace: protectedProcedure.query(async ({ ctx }) => {
    const consultantId = await consultantIdForUser(ctx.db, ctx.session.user.id);
    if (consultantId === null) return [];

    const calls = await ctx.db.calls.findMany({
      where: { consultant_id: consultantId },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: 20,
      select: { id: true, name: true, date: true, type: true, duration: true },
    });

    // `date` is a DATE column, which Prisma hands back as a Date at UTC
    // midnight. Rendered in any negative-offset zone that reads as the day
    // before, which is exactly the off-by-one the logs table had. Every other
    // boundary in the app hands dates over as ISO date-only strings; this one
    // should too.
    return calls.map((call) => ({
      ...call,
      date: call.date.toISOString().slice(0, 10),
    }));
  }),

  /**
   * One saved call, shaped like the analysis API's envelope so the workspace
   * can render a stored call with the same components it uses for a fresh
   * upload. Authorized against the caller rather than trusting the id.
   */
  getWorkspaceFile: protectedProcedure
    .input(z.number())
    .query(async ({ ctx, input }) => {
      const call = await ctx.db.calls.findUnique({
        where: { id: input },
        include: { call_emotions: { include: { emotions: true } } },
      });

      if (!call) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Llamada no encontrada",
        });
      }

      await authorizeConsultantAccess(
        ctx.db,
        ctx.session.user.id,
        call.consultant_id,
      );

      const totalSeconds = call.duration ?? 0;
      const pad = (n: number) => n.toString().padStart(2, "0");

      return {
        id: `saved-${call.id}`,
        name: call.name ?? "Llamada guardada",
        date: call.date.toISOString().slice(0, 10),
        type: call.type ?? "",
        duration: `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}`,
        transcript: Array.isArray(call.diarized_transcript)
          ? call.diarized_transcript
          : [],
        report: {
          summary: call.summary ?? "",
          feedback: call.feedback ?? "",
          keyTopics: call.main_ideas ?? [],
          emotions: call.call_emotions.map((link) => link.emotions.name),
          sentiment: call.sentiment_analysis ?? "",
          output: call.output ?? "",
          riskWords: call.risk_words ?? [],
          // Never stored, so unknown. Zero would read as the worst score.
          rating: null,
          satisfaction: call.satisfaction ?? 0,
        },
      };
    }),

  createCall: consultantProcedure
    .input(callSchema)
    .mutation(async ({ ctx, input }) => {
      const { client_id, consultant_id, emotions, ...restData } = input;

      // A call is filed under the consultant who saves it. The id travels in
      // the payload because the workspace has always sent it, but it is
      // checked, not trusted: accepting any id let one account put calls —
      // scores, summaries, transcripts — on another consultant's record, where
      // they would count in that person's metrics and appear in their logs.
      if (consultant_id !== ctx.consultantId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Solo puedes guardar llamadas a tu propio nombre.",
        });
      }

      // This used to look for an existing call with the same (date, client,
      // consultant) and UPDATE it — an implicit upsert on a day-granular key.
      // A consultant who spoke to the same client twice in one day silently
      // destroyed the first call, transcript and all, and the toast said
      // "actualizada" as though that were the intent. No unique constraint
      // backs that key, and the iOS write path (callController.createCall)
      // always inserted, so the two writers disagreed about what a call is.
      // Two calls with one client on one day are two calls.
      const result = await ctx.db.calls.create({
        data: {
          ...restData,
          client: {
            connect: {
              id: client_id,
            },
          },
          consultant: {
            connect: {
              id: ctx.consultantId,
            },
          },
        },
      });

      // The report has always displayed emotions and the schema has always had
      // `emotions` + `call_emotions` to hold them, but no writer ever filled
      // them: the tables had DDL and zero rows, and Client Insight hardcoded
      // `emotions: []` because there was nothing to read. `emotions.name` is
      // unique and VARCHAR(100), so names are normalised and deduplicated
      // before they become rows.
      const names = [
        ...new Set(
          (emotions ?? [])
            .map((name) => name.trim().slice(0, 100))
            .filter(Boolean),
        ),
      ];

      for (const name of names) {
        const emotion = await ctx.db.emotions.upsert({
          where: { name },
          create: { name },
          update: {},
        });

        await ctx.db.call_emotions.create({
          data: { call_id: result.id, emotion_id: emotion.id },
        });
      }

      return { message: "creada", result: result };
    }),
});
