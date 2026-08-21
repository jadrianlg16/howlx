//smartRecom/routers/clientInsight.ts
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";
import { generateClientInsight } from "howl/app/smartRecom/services/clientInsightService";
import { mockClients } from "howl/app/smartRecom/data/mockClientDB";
import { FileData, ClientInsightResponse } from '../models/types';

export const clientInsightRouter = createTRPCRouter({
  getClientInsight: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const client = await ctx.db.client.findUnique({
        where: { id: input.id },
        include: {
          calls: {
            include: {
              // `emotions: []` was hardcoded below because nothing wrote these
              // rows. Calls saved from now on carry them.
              call_emotions: { include: { emotions: true } },
            },
          },
        }
      });
      // const client = mockClients.find((c) => c.id === input.id);
      if (!client) throw new Error("Client not found");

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
          ? (call.diarized_transcript as unknown as { speaker: string; text: string }[])
          : undefined,
      })) as FileData[];

      const insight = await generateClientInsight(callsFileData);
      return insight;
    }),
});