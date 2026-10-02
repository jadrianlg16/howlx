import { z } from "zod";
import {
  createTRPCRouter,
  consultantProcedure,
  protectedProcedure,
} from "@/server/api/trpc";
import { authorizeConsultantAccess } from "@/server/api/authz";
import {
  getCallsByRangeSP,
  generateFeedbackMetrics,
} from "../services/feedbackManagerService";
import { generateAISummaryFromMetrics } from "../services/aiSummaryService";

export const feedbackManagerRouter = createTRPCRouter({
  getFeedbackMetrics: protectedProcedure
    .input(
      z.object({
        consultantId: z.number(),
        interval: z.enum(["dia", "semana", "mes"]),
      }),
    )
    .query(async ({ ctx, input }) => {
      // The client sends a consultantId; it is checked rather than trusted.
      // Unauthenticated callers previously read any consultant's metrics —
      // including client names and email addresses in topClients — just by
      // incrementing this number.
      await authorizeConsultantAccess(
        ctx.db,
        ctx.session.user.id,
        input.consultantId,
      );

      const formattedDate = new Date().toISOString().split("T")[0]!;
      const calls = await getCallsByRangeSP(
        input.consultantId,
        formattedDate,
        input.interval,
      );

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

      return generateFeedbackMetrics(calls, currentStart, previousStart);
    }),

  /**
   * A coaching summary of metrics the caller already holds. It reads no data,
   * but it spends the organisation's model quota, so it is for members of
   * the organisation chart, like every other AI tool.
   */
  generateAISummary: consultantProcedure
    .input(
      z.object({
        // The shape getFeedbackMetrics returned; only passed on to the prompt.
        metrics: z.any(),
        interval: z.enum(["dia", "semana", "mes"]),
      }),
    )
    .mutation(async ({ input }) => {
      const summary = await generateAISummaryFromMetrics(
        input.metrics,
        input.interval,
      );
      return { summary };
    }),
});
