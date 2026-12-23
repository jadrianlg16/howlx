import { clientSchema } from "@/app/utils/schemas/clientSchema";
import { Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, consultantProcedure, adminProcedure } from "../trpc";
import { z } from "zod";

/**
 * Run a client write, naming the one conflict it can hit.
 *
 * `client.email` is the table's only unique column besides its id, so P2002
 * means that address is taken. Unhandled, it reached the form as Prisma's
 * multi-line "Invalid `ctx.db.client.create()` invocation" text.
 */
async function explainDuplicateEmail<T>(write: Promise<T>): Promise<T> {
  try {
    return await write;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "Ya existe un cliente con ese correo",
        cause: error,
      });
    }
    throw error;
  }
}

export const clientRouter = createTRPCRouter({
  createClient: adminProcedure
    .input(clientSchema)
    .mutation(async ({ ctx, input }) => {
      return explainDuplicateEmail(
        ctx.db.client.create({
          data: {
            ...input,
          },
        }),
      );
    }),

  /**
   * Full client rows, contact details included, optionally for one company.
   * The administrator's directory is the only screen that shows a client's
   * email address, so it is the only caller.
   */
  get: adminProcedure
    .input(z.number().nullable())
    .query(async ({ ctx, input }) => {
      if (!input) {
        return ctx.db.client.findMany({
          include: {
            company: true,
          },
        });
      } else {
        return ctx.db.client.findMany({
          where: {
            company_id: input,
          },
          include: {
            company: true,
          },
        });
      }
    }),

  /** One full client row, for the administrator's directory. */
  getById: adminProcedure.input(z.number()).query(async ({ ctx, input }) => {
    return ctx.db.client.findUnique({
      where: {
        id: input,
      },
      include: {
        company: true,
      },
    });
  }),

  /**
   * Who a call can be filed against: the client picker when saving a call and
   * the one in Client Insight. A consultant needs the whole list — a call can
   * be with any client — but only names and the company, so that is all this
   * returns. Email addresses stay on the administrator's directory (`get`).
   */
  getAll: consultantProcedure.query(async ({ ctx }) => {
    return ctx.db.client.findMany({
      select: {
        id: true,
        firstname: true,
        lastname: true,
        company_id: true,
        company: { select: { id: true, name: true } },
      },
    });
  }),

  editClient: adminProcedure
    .input(clientSchema.extend({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      return explainDuplicateEmail(
        ctx.db.client.update({
          where: {
            id: input.id,
          },
          data: {
            ...input,
          },
        }),
      );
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
        },
      });
    }),
});
