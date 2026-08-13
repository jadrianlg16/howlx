import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";
//import { resolveClientOrCompany } from "../services/clientResolver";
import { chatClientController } from "../services/conversationalClientResolver";

export const clientResolverRouter = createTRPCRouter({
  /*OLD: resolveClient: publicProcedure
    .input(z.object({ query: z.string() }))
    .mutation(async ({ input }) => {
      return resolveClientOrCompany(input.query);
    }),*/

  conversationalResolve: protectedProcedure
    .input(z.object({ message: z.string().min(1).max(500) }))
    .mutation(async ({ input, ctx }) => {
      const clients = await ctx.db.client.findMany({});
      const response = await chatClientController(input.message, clients);
      return { response };
    }),
});