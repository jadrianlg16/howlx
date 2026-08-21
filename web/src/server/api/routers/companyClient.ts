import { clientSchema } from "@/app/utils/schemas/clientSchema";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure, adminProcedure } from "../trpc";
import { z } from "zod";

export const clientRouter = createTRPCRouter({
    createClient: adminProcedure
        .input(clientSchema)
        .mutation(async ({ctx, input}) => {
            return ctx.db.client.create({
                data: {
                    ...input,
                }
            })
        }),

    get: protectedProcedure
        .input(z.number().nullable())
        .query(async ({ctx, input}) => {
            if (!input) {
                return ctx.db.client.findMany({
                    include: {
                        company: true,
                    }
                })
            } else {
                return ctx.db.client.findMany({
                    where: {
                        company_id: input,
                    },
                    include: {
                        company: true,
                    }
                })
            }
        }),

    getByCompanyId: protectedProcedure
        .input(z.number())
        .query(async ({ctx, input}) => {
            return ctx.db.client.findMany({
                where: {
                    company_id: input,
                },
            })
        }),

    getById: protectedProcedure
        .input(z.number())
        .query(async ({ctx, input}) => {
            return ctx.db.client.findUnique({
                where: {
                    id: input,
                },
                include: {
                    company: true,
                }
            })
        }),

    getAll: protectedProcedure
        .query(async ({ctx}) => {
            return ctx.db.client.findMany({
                include: {
                    company: true,
                }
            })
        }
    ),

    editClient: adminProcedure
        .input(clientSchema.extend({ id: z.number() }))
        .mutation(async ({ ctx, input }) => {
            return ctx.db.client.update({
                where: {
                    id: input.id,
                },
                data: {
                    ...input,
                }
            })
        }),

    deleteClient: adminProcedure
        .input(z.number())
        .mutation(async ({ ctx, input }) => {
            // `calls.client_id` is NOT NULL while its foreign key is
            // ON DELETE SET NULL, so Postgres cannot honour the delete and
            // raises 23502 — which reached the user as a raw Prisma error.
            // Three of the six seeded clients own calls and were therefore
            // undeletable with no way to find out why, and no UI anywhere
            // deletes a call. Refuse first, and say what is in the way.
            const calls = await ctx.db.calls.count({ where: { client_id: input } });

            if (calls > 0) {
                throw new TRPCError({
                    code: "CONFLICT",
                    message: `No se puede eliminar este cliente: tiene ${calls} llamada(s) registradas. Reasigna o elimina esas llamadas primero.`,
                });
            }

            return ctx.db.client.delete({
                where: {
                    id: input,
                }
            })
        }
    ),

})