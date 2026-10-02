import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";
import { mintToken } from "../tokens";

/**
 * Managing one's own API tokens.
 *
 * Deliberately scoped to the caller in every procedure: there is no "list all
 * tokens" and no way to reach someone else's, not even for an administrator.
 * An admin who could mint a token for another user could act as them
 * indefinitely and invisibly, which is a bigger power than any screen in this
 * product grants.
 */

/** Enough tokens for a few tools, few enough that the list stays meaningful. */
const MAX_TOKENS_PER_USER = 10;

export const apiTokenRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const tokens = await ctx.db.api_token.findMany({
      where: { user_id: ctx.session.user.id },
      orderBy: { created_at: "desc" },
      // Never token_hash: it is not secret enough to be worth sending and not
      // useful enough to justify the risk.
      select: {
        id: true,
        name: true,
        prefix: true,
        created_at: true,
        last_used_at: true,
        revoked_at: true,
      },
    });

    return tokens.map((token) => ({
      id: token.id,
      name: token.name,
      prefix: token.prefix,
      createdAt: token.created_at.toISOString(),
      lastUsedAt: token.last_used_at?.toISOString() ?? null,
      revokedAt: token.revoked_at?.toISOString() ?? null,
    }));
  }),

  /**
   * Mint a token. The returned value is shown once and cannot be recovered —
   * only its hash is stored.
   */
  create: protectedProcedure
    .input(z.object({ name: z.string().trim().max(100).default("") }))
    .mutation(async ({ ctx, input }) => {
      const live = await ctx.db.api_token.count({
        where: { user_id: ctx.session.user.id, revoked_at: null },
      });
      if (live >= MAX_TOKENS_PER_USER) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Ya tienes ${MAX_TOKENS_PER_USER} tokens activos. Revoca uno antes de crear otro.`,
        });
      }

      const minted = mintToken();
      const record = await ctx.db.api_token.create({
        data: {
          user_id: ctx.session.user.id,
          name: input.name,
          token_hash: minted.hash,
          prefix: minted.prefix,
        },
        select: { id: true, name: true, prefix: true, created_at: true },
      });

      return {
        id: record.id,
        name: record.name,
        prefix: record.prefix,
        createdAt: record.created_at.toISOString(),
        /** The only time this exists outside the caller's hands. */
        token: minted.token,
      };
    }),

  /**
   * Revoke. A tombstone rather than a delete: a token that was used should
   * stay auditable after it stops working.
   */
  revoke: protectedProcedure
    .input(z.number().int().positive())
    .mutation(async ({ ctx, input }) => {
      const token = await ctx.db.api_token.findUnique({
        where: { id: input },
        select: { user_id: true },
      });
      if (!token || token.user_id !== ctx.session.user.id) {
        // Same answer either way: whether a token id exists is not something
        // a stranger should be able to probe for.
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Token no encontrado",
        });
      }

      await ctx.db.api_token.update({
        where: { id: input },
        data: { revoked_at: new Date() },
      });
      return { id: input };
    }),
});
