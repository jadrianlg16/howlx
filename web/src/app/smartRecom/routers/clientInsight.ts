import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, consultantProcedure } from "@/server/api/trpc";
import { callsInScope, readableConsultantIds } from "@/server/api/authz";
import { generateClientInsight } from "@/app/smartRecom/services/clientInsightService";
import type { FileData } from "../models/types";

export const clientInsightRouter = createTRPCRouter({
  /**
   * A pre-call briefing on one client, built from that client's calls.
   *
   * Only the calls the caller may read go into it: their own, those of the
   * consultants they supervise, or all of them for an administrator — the
   * same rule `authorizeConsultantAccess` applies to a single call. The
   * briefing returns each call's summary, feedback and transcript, so
   * including a call the caller could not open in the workspace would hand it
   * over here instead. A client shared by several consultants therefore
   * produces a different briefing for each of them, drawn from what each may
   * already see.
   */
  getClientInsight: consultantProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      const scope = await readableConsultantIds(ctx.db, ctx.session.user.id);

      const client = await ctx.db.client.findUnique({
        where: { id: input.id },
        include: {
          calls: {
            where: callsInScope(scope),
            // Newest first: askAI keeps only the start of the context, so
            // with many calls it is the oldest that are cut off. `date` has no
            // time, so the id settles calls from the same day.
            orderBy: [{ date: "desc" }, { id: "desc" }],
            include: {
              // `emotions: []` was hardcoded below because nothing wrote these
              // rows. Calls saved from now on carry them.
              call_emotions: { include: { emotions: true } },
            },
          },
        },
      });
      if (!client) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });
      }

      // Checked here rather than left to generateClientInsight, so no model
      // call is made, and so "none of the calls are yours" reads the same as
      // "there are no calls": whether a colleague has spoken to this client is
      // not something the briefing should reveal.
      if (client.calls.length === 0) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No calls found for this client",
        });
      }

      const callsFileData = client.calls.map((call) => ({
        client_name: client.firstname + " " + client.lastname,
        id: call.id,
        name: call.name,
        date: call.date,
        type: call.type,
        duration: call.duration,
        report: {
          feedback: call.feedback,
          keyTopics: call.main_ideas,
          emotions: call.call_emotions.map((link) => link.emotions.name),
          sentiment: call.sentiment_analysis,
          output: call.output,
          summary: call.summary,
          rating: call.satisfaction,
        },
        // This was commented out, so the report modal's "Transcripción" panel
        // could never render. Uncommenting the original line would not have
        // worked either: it read `call.transcript`, which schema.prisma
        // declares as `String?`, and the consumer calls `.map` on it. The
        // speaker-labelled segments live in `diarized_transcript Json?`.
        transcript: Array.isArray(call.diarized_transcript)
          ? (call.diarized_transcript as unknown as {
              speaker: string;
              text: string;
            }[])
          : undefined,
      })) as FileData[];

      const insight = await generateClientInsight(callsFileData);
      return insight;
    }),
});
