import { PrismaAdapter } from "@auth/prisma-adapter";
import {
  CredentialsSignin,
  type DefaultSession,
  type NextAuthConfig,
} from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { env } from "howl/env";
import { db } from "howl/server/db";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { clientAddress, loginGate } from "./loginThrottle";
import { lockoutCode } from "@/app/utils/loginLockout";

/**
 * Module augmentation for `next-auth` types. Allows us to add custom properties to the `session`
 * object and keep type safety.
 *
 * @see https://next-auth.js.org/getting-started/typescript#module-augmentation
 */
declare module "next-auth" {
  interface Session extends DefaultSession {
    user: {
      id: string;
    } & DefaultSession["user"];
  }
}

/**
 * Options for NextAuth.js used to configure adapters, providers, callbacks, etc.
 *
 * @see https://next-auth.js.org/configuration/options
 */
/**
 * A real bcrypt hash of a value nothing can supply, so the comparison for an
 * unknown address does the same work as one for a known address.
 */
const NO_SUCH_USER_HASH =
  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

/**
 * A sign-in refused by the throttle, not by the password. The code is the
 * one part of a credentials error next-auth hands to the browser; it carries
 * the wait so the form can say how long.
 */
class TooManyAttempts extends CredentialsSignin {
  constructor(retryAfterSeconds: number) {
    super();
    this.code = lockoutCode(retryAfterSeconds);
  }
}

export const authConfig = {
  // Behind Docker / any reverse proxy the request host isn't one next-auth v5
  // recognises, and it throws UntrustedHost on every auth call without this.
  trustHost: true,
  session: {
    strategy: "jwt", // Ensure sessions work for credentials
  },
  providers: [
    // Entra ID is only registered when it's actually configured; without it
    // the credentials provider below is the only way in.
    ...(env.AUTH_MICROSOFT_ENTRA_ID_ID &&
    env.AUTH_MICROSOFT_ENTRA_ID_SECRET &&
    env.AUTH_MICROSOFT_ENTRA_ID_ISSUER
      ? [
          MicrosoftEntraID({
            clientId: env.AUTH_MICROSOFT_ENTRA_ID_ID,
            clientSecret: env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
            issuer: env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
          }),
        ]
      : []),

    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: {
          label: "Email",
          type: "email",
          placeholder: "mail@example.com",
        },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error("Email o contraseña vacíos");
        }

        // Before the lookup and the bcrypt compare: a refused attempt costs
        // nothing and learns nothing. See loginThrottle.ts.
        const email = credentials.email as string;
        const address = clientAddress(request.headers);
        const gate = loginGate().check(email, address);
        if (!gate.allowed) {
          throw new TooManyAttempts(gate.retryAfterSeconds);
        }

        const user = await db.user.findUnique({
          where: { email },
        });

        /**
         * One answer for every way of being wrong.
         *
         * This used to throw "Usuario no encontrado" for an unknown address and
         * "Credenciales inválidas" for a bad password. A plain Error reaches the
         * browser only as next-auth's `error=Configuration`, so the distinction
         * bought nothing — but it was written into the server log, and any
         * future change that surfaced the message would turn the login form
         * into a way to ask which email addresses have accounts. Both are now
         * next-auth's own CredentialsSignin (code "credentials"), which also
         * keeps a wrong password apart from a lockout and from a real
         * configuration fault.
         *
         * The compare runs even when there is no user, against a fixed hash, so
         * an unknown address costs the same time as a wrong password. Skipping
         * it returned noticeably faster and answered the same question.
         */
        const hash = user?.hashedPassword ?? NO_SUCH_USER_HASH;
        const isValid = await bcrypt.compare(
          credentials.password as string,
          hash,
        );

        if (!user?.hashedPassword || !isValid) {
          loginGate().recordFailure(email, address);
          throw new CredentialsSignin();
        }

        loginGate().recordSuccess(email);
        return user;
      },
    }),
  ],
  adapter: PrismaAdapter(db),
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id!; // Ensure `id` is a string
      }
      return token;
    },
    async session({ session, token }) {
      if (typeof token.id === "string") {
        session.user.id = token.id;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
