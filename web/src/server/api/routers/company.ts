import { z } from 'zod';

import {
  createTRPCRouter,
  protectedProcedure,
  adminProcedure,
} from 'howl/server/api/trpc';
import { companySchema } from '@/app/utils/schemas/companySchemas';

export const companyRouter = createTRPCRouter({
    createCompany: adminProcedure
        .input(companySchema)
        .mutation(async ({ ctx, input }) => {
            const { address, ...companyData } = input;
            return ctx.db.company.create({
                data: {
                    ...companyData,
                    address: address
                        ? {
                              create: address,
                          }
                        : undefined,
                }
            });
    }),

    getAll: protectedProcedure
    .query(async ({ctx}) => {
        const companies = ctx.db.company.findMany({
            include: {
                address: true,
                _count: {
                    select: {
                      client: true,
                    },
                }
            },
            
        })
        console.log("RESULT", companies);
        
        return companies;
    }),

    getById: protectedProcedure
    .input(z.number())
    .query(async ({ctx, input}) => {
        return ctx.db.company.findUnique({
            where: {
                id: input,
            },
            include: {
                address: true,
                _count: {
                    select: {
                      client: true,
                    },
                }
            }
        });
    }),

    editCompany: adminProcedure
        .input(companySchema.extend({ id: z.number() }))
        .mutation(async ({ ctx, input }) => {
            const { address, ...companyData } = input;
            return ctx.db.company.update({
                where: {
                    id: input.id,
                },
                data: {
                    ...companyData,
                    // `update` on a to-one relation requires the related row to
                    // already exist. The seed creates companies with no address
                    // row, so editing any of them threw a raw Prisma error and
                    // left the form stuck in edit mode. upsert writes the row
                    // the first time and updates it after.
                    address: address
                        ? {
                              upsert: {
                                  create: address,
                                  update: address,
                              },
                          }
                        : undefined,
                }
            });
    }),

    deleteCompany: adminProcedure
        .input(z.number())
        .mutation(async ({ ctx, input }) => {
            return ctx.db.company.delete({
                where: {
                    id: input,
                }
            });
    }),
    
})