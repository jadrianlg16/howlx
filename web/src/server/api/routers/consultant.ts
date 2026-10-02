import { createTRPCRouter, adminProcedure } from "howl/server/api/trpc";

export const consultantRouter = createTRPCRouter({
  /**
   * Every consultant, for the administrator's feedback dashboard — the only
   * screen that lists them. The organisation chart is not something a
   * consultant, let alone an account outside it, needs to enumerate.
   */
  getAll: adminProcedure.query(async ({ ctx }) => {
    return ctx.db.consultant.findMany({
      select: {
        id: true,
        firstname: true,
        lastname: true,
      },
    });
  }),
});
