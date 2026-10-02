import { PrismaAdapter } from "@auth/prisma-adapter";
import { type DefaultSession, type NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { env } from "howl/env";
import { db } from "howl/server/db";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";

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
      // ...other properties
      // role: UserRole;
    } & DefaultSession["user"];
  }

  // interface User {
  //   // ...other properties
  //   // role: UserRole;
  // }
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

export const authConfig = {
  // Behind Docker / any reverse proxy the request host isn't one next-auth v5
  // recognises, and it throws UntrustedHost on every auth call without this.
  trustHost: true,
  session: {
    strategy: "jwt", // Ensure sessions work for credentials
  },
  providers: [
    // DiscordProvider,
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
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error("Email o contraseña vacíos");
        }

        const user = await db.user.findUnique({
          where: { email: credentials.email as string },
        });

        /**
         * One answer for every way of being wrong.
         *
         * This used to throw "Usuario no encontrado" for an unknown address and
         * "Credenciales inválidas" for a bad password. next-auth collapses both
         * into a generic CredentialsSignin before the browser sees them, so the
         * distinction bought nothing — but it is written into the server log,
         * and any future change that surfaced the message would turn the login
         * form into a way to ask which email addresses have accounts.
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
          throw new Error("Credenciales inválidas");
        }

        return user;
      },
    }),

    /**
     * ...add more providers here.
     *
     * Most other providers require a bit more work than the Discord provider. For example, the
     * GitHub provider requires you to add the `refresh_token_expires_in` field to the Account
     * model. Refer to the NextAuth.js docs for the provider you want to use. Example:
     *
     * @see https://next-auth.js.org/providers/github
     */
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
    // session: ({ session, user }) => ({
    //   ...session,
    //   user: {
    //     ...session.user,
    //     id: user.id,
    //   },
    // }),
  },
} satisfies NextAuthConfig;
