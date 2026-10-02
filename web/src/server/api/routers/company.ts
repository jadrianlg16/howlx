import { z } from "zod";
import { TRPCError } from "@trpc/server";

import {
  createTRPCRouter,
  consultantProcedure,
  adminProcedure,
} from "howl/server/api/trpc";
import { companySchema } from "@/app/utils/schemas/companySchemas";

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
        },
      });
    }),

  /**
   * Every company, for the administrator's directory and for the company
   * picker a consultant fills in when saving a call. Companies are the
   * organisation's customers, not people, so a consultant may list them; an
   * account outside the organisation chart may not.
   */
  getAll: consultantProcedure.query(async ({ ctx }) => {
    const companies = ctx.db.company.findMany({
      include: {
        address: true,
        _count: {
          select: {
            client: true,
          },
        },
      },
    });

    return companies;
  }),

  /** One company, for the administrator's directory. */
  getById: adminProcedure.input(z.number()).query(async ({ ctx, input }) => {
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
        },
      },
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
        },
      });
    }),

  deleteCompany: adminProcedure
    .input(z.number())
    .mutation(async ({ ctx, input }) => {
      // `client.company_id` is nullable with ON DELETE SET NULL, so this
      // used to succeed and silently detach every client the company
      // had: they vanished from the company view, kept their calls, and
      // their "Ver Empresa" button rendered a stray "0". Deleting an
      // employer is not the same as deleting its people — make the
      // administrator move them first.
      const clients = await ctx.db.client.count({
        where: { company_id: input },
      });

      if (clients > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `No se puede eliminar esta empresa: tiene ${clients} cliente(s) asociados. Reasígnalos a otra empresa o elimínalos primero.`,
        });
      }

      return ctx.db.company.delete({
        where: {
          id: input,
        },
      });
    }),
});
