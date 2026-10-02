import { z } from "zod";
import bcrypt from "bcryptjs";

import { createTRPCRouter, publicProcedure } from "howl/server/api/trpc";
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
    .mutation(async ({ ctx, input }) => {
      const { name, email, password } = input;

      // Check if the user already exists
      const existingUser = await ctx.db.user.findUnique({ where: { email } });
      if (existingUser) {
        throw new Error("User already exists");
      }

      // Hash the password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Create the new user. Only the public fields go back: the whole row
      // used to, bcrypt hash included.
      const user = await ctx.db.user.create({
        data: { name, email, hashedPassword },
        select: { id: true, name: true, email: true },
      });

      return { success: true, user };
    }),

  // `deleteUser` used to live here as a publicProcedure taking an email:
  // an unauthenticated POST could delete any account, and consultant.user_id
  // cascades, so it took the role rows with it. It had no caller anywhere in
  // src/, so it is removed rather than gated. Account deletion, if it is ever
  // wanted, belongs behind an admin-only procedure that identifies the target
  // by id and refuses to delete the caller's own last administrator.
});
