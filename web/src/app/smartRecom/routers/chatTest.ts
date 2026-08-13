//smartRecom/routers/chatTest.ts
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";
import { askAI } from "../services/aiService";

export const chatTestRouter = createTRPCRouter({
  chatTest: protectedProcedure
    .input(z.object({ question: z.string().min(1).max(500) }))
    .mutation(async ({ input }) => {
      const result = await askAI({
        systemPrompt: 'Responde la siguiente pregunta como un asistente amigable.',
        context: '',
        question: input.question,
      });
      return { response: result };
    }),
});