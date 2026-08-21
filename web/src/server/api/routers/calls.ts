import { callSchema } from "@/app/utils/schemas/callSchema";
import { createTRPCRouter, protectedProcedure } from "howl/server/api/trpc";

export const callRouter = createTRPCRouter({

  getAll: protectedProcedure
  .query(async ({ ctx }) => {
    const calls = await ctx.db.calls.findMany({
      include: {
        client: {
          select: {
            id: true,
            firstname: true,
            lastname: true,
          }
        }
      }
    });

    return calls;
  }),

  getByConsultantId: protectedProcedure
  .query(async ({ ctx }) => {
    const user = await ctx.db.user.findUnique({
      where: {
        id: ctx.session.user.id,
      },
      select: {
        consultant: {
          select: {
            id: true,
          }
        }
      }
    });
    const id = user?.consultant ? user.consultant[0]?.id : undefined;
    if (!id) {
      return [];
    }

    const calls = await ctx.db.calls.findMany({
      where: {
        consultant_id: id,
      },
      include: {
        client: {
          select: {
            id: true,
            firstname: true,
            lastname: true,
          }
        }
      }
    });
    return calls;
  }),

  createCall: protectedProcedure
  .input(callSchema)
  .mutation(async ({ ctx, input }) => {

    const { client_id, consultant_id, ...restData } = input;

    // This used to look for an existing call with the same (date, client,
    // consultant) and UPDATE it — an implicit upsert on a day-granular key.
    // A consultant who spoke to the same client twice in one day silently
    // destroyed the first call, transcript and all, and the toast said
    // "actualizada" as though that were the intent. No unique constraint
    // backs that key, and the iOS write path (callController.createCall)
    // always inserted, so the two writers disagreed about what a call is.
    // Two calls with one client on one day are two calls.
    const result = await ctx.db.calls.create({
      data: {
        ...restData,
        client: {
          connect: {
            id: client_id,
          }
        },
        consultant: {
          connect: {
            id: consultant_id,
          }
        }
      }
    });

    return { message: "creada", result: result }
  }),
});