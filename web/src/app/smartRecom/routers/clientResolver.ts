import { z } from "zod";
import { createTRPCRouter, consultantProcedure } from "howl/server/api/trpc";
import { callsInScope, readableConsultantIds } from "howl/server/api/authz";
import { chatClientController } from "../services/conversationalClientResolver";

export const clientResolverRouter = createTRPCRouter({
  /**
   * Resolve a free-text request to one client, for Client Insight.
   *
   * The candidate list is what goes into the model's prompt, so it is limited
   * to clients the caller has a reason to ask about: those with at least one
   * call the caller may read. That is exactly the set Client Insight can brief
   * on — any other client would resolve only to "no calls found" — and it
   * keeps the rest of the organisation's client list out of the prompt.
   */
  conversationalResolve: consultantProcedure
    .input(z.object({ message: z.string().min(1).max(500) }))
    .mutation(async ({ input, ctx }) => {
      const scope = await readableConsultantIds(ctx.db, ctx.session.user.id);
      const clients = await ctx.db.client.findMany({
        where:
          scope === "all"
            ? undefined
            : { calls: { some: callsInScope(scope) } },
        select: { id: true, firstname: true, lastname: true },
      });
      const response = await chatClientController(input.message, clients);
      return { response };
    }),
});
