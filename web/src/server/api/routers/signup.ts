import { z } from "zod";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { createTRPCRouter, publicProcedure } from "howl/server/api/trpc";
import { clientAddress, signupThrottle } from "howl/server/auth/loginThrottle";
import {
  emailSchema,
  nameSchema,
  passwordSchema,
} from "@/app/utils/schemas/authSchemas";

export const signupRouter = createTRPCRouter({
  signup: publicProcedure
    // The same rules the signup form shows. The server used to accept any
    // six characters, so the form's policy held only for people who used the
    // form.
    .input(
      z.object({
        name: nameSchema,
        email: emailSchema,
        password: passwordSchema,
      }),
    )
    /**
     * One answer for a new address and for one already registered.
     *
     * It used to fail with "User already exists", which made the public form
     * a way to ask whether any address has an account. Now both cases answer
     * `{ success: true }` after the same work (a bcrypt hash and a lookup),
     * and the form tells the person to sign in: whoever owns the existing
     * account signs in as before, and nobody else learns it exists. Nothing
     * about an existing account changes.
     */
    .mutation(async ({ ctx, input }) => {
      const { name, email, password } = input;

      const address = clientAddress(ctx.headers);
      const throttle = signupThrottle();
      const waitMs = throttle.retryAfterMs(address);
      if (waitMs > 0) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Demasiados registros desde esta red. Vuelve a intentarlo en ${Math.ceil(waitMs / 60_000)} min.`,
        });
      }
      throttle.recordFailure(address);

      // Hashed before the lookup, so an existing address costs the same as a
      // new one.
      const hashedPassword = await bcrypt.hash(password, 10);
      const existingUser = await ctx.db.user.findUnique({
        where: { email },
        select: { id: true },
      });

      if (!existingUser) {
        try {
          await ctx.db.user.create({
            data: { name, email, hashedPassword },
            select: { id: true },
          });
        } catch (error) {
          // Two sign-ups for one address at once: the second loses the race
          // on the unique index, and answers like any existing address.
          const duplicate =
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002";
          if (!duplicate) throw error;
        }
      }

      return { success: true };
    }),

  // `deleteUser` used to live here as a publicProcedure taking an email:
  // an unauthenticated POST could delete any account, and consultant.user_id
  // cascades, so it took the role rows with it. It had no caller anywhere in
  // src/, so it is removed rather than gated. Account deletion, if it is ever
  // wanted, belongs behind an admin-only procedure that identifies the target
  // by id and refuses to delete the caller's own last administrator.
});
