// 3. routers/feedbackManager.ts
// smartRecom/routers/feedbackManager.ts
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";
import { authorizeConsultantAccess } from "howl/server/api/authz";
import { getCallsByRangeSP, generateFeedbackMetrics, groupByClient } from "../services/feedbackManagerService";
import { generateAISummaryFromMetrics } from "../services/aiSummaryService";

export const feedbackManagerRouter = createTRPCRouter({
  getFeedbackMetrics: protectedProcedure
    .input(z.object({
      consultantId: z.number(),
      interval: z.enum(["dia", "semana", "mes"]),
    }))
    .query(async ({ ctx, input }) => {
      // The client sends a consultantId; it is checked rather than trusted.
      // Unauthenticated callers previously read any consultant's metrics —
      // including client names and email addresses in topClients — just by
      // incrementing this number.
      await authorizeConsultantAccess(ctx.db, ctx.session.user.id, input.consultantId);

      const formattedDate = new Date().toISOString().split("T")[0]!;
      const calls = await getCallsByRangeSP(
        input.consultantId,
        formattedDate,
        input.interval
      );

      console.log("Calls recibidas del SP:", calls);

      const today = new Date();
      const currentStart = new Date(today);
      const previousStart = new Date(today);

      if (input.interval === "semana") {
        currentStart.setDate(currentStart.getDate() - 7);
        previousStart.setDate(previousStart.getDate() - 14);
      } else if (input.interval === "mes") {
        currentStart.setDate(currentStart.getDate() - 30);
        previousStart.setDate(previousStart.getDate() - 60);
      } else {
        currentStart.setHours(0, 0, 0, 0);
        previousStart.setDate(previousStart.getDate() - 1);
        previousStart.setHours(0, 0, 0, 0);
      }


      // here also 
      return generateFeedbackMetrics(calls, currentStart, previousStart);;
    }),

  generateAISummary: protectedProcedure
    .input(z.object({
      metrics: z.any(), // Puedes tipar esto mejor si lo deseas
      interval: z.enum(["dia", "semana", "mes"]),
    }))
    .mutation(async ({ input }) => {
      const summary = await generateAISummaryFromMetrics(input.metrics, input.interval);
      return { summary };
    }),
});