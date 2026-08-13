import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    AUTH_SECRET:
      process.env.NODE_ENV === "production"
        ? z.string()
        : z.string().optional(),
    // AZURE_AD_CLIENT_ID: z.string(),
    // AZURE_AD_CLIENT_SECRET: z.string(),
    // AZURE_AD_TENANT_ID: z.string(),
    // Optional: when unset, the Entra ID provider is not registered and the
    // app falls back to the email + password credentials provider.
    AUTH_MICROSOFT_ENTRA_ID_ID: z.string().optional(),
    AUTH_MICROSOFT_ENTRA_ID_SECRET: z.string().optional(),
    AUTH_MICROSOFT_ENTRA_ID_ISSUER: z.string().optional(),
    // next-auth v5 rejects requests from unrecognised hosts unless told to
    // trust the proxy/container host.
    AUTH_TRUST_HOST: z.string().optional(),
    DATABASE_URL: z.string().url(),
    // Optional, and currently unused by web/ — nothing here imports the openai
    // package. It is forwarded to the api/ service, which needs it only when
    // the admin settings page switches the provider to OpenAI.
    OPENAI_API_KEY: z.string().optional(),
    // Used directly by web/: smartRecom/services/aiService.ts calls Gemini
    // without going through the api/ provider abstraction. That file also
    // reads GEMINI_MODEL via bare process.env — undeclared here on purpose,
    // adding it would change build-time validation.
    GEMINI_API_KEY: z.string().optional(),
    JWT_SECRET: z.string().optional(),
    /** Server-side base URL for the FastAPI service. */
    HOWLX_API_URL: z.string().url().default("http://localhost:8000"),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
      
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * NEXT_PUBLIC_.
   */
  client: {
    // NEXT_PUBLIC_CLIENTVAR: z.string(),
    //NEXT_PUBLIC_GEMINI_API_KEY: z.string(),


  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  runtimeEnv: {
    AUTH_SECRET: process.env.AUTH_SECRET,
    // AZURE_AD_CLIENT_ID: process.env.AZURE_AD_CLIENT_ID,
    // AZURE_AD_CLIENT_SECRET: process.env.AZURE_AD_CLIENT_SECRET,
    // AZURE_AD_TENANT_ID: process.env.AZURE_AD_TENANT_ID,
    AUTH_MICROSOFT_ENTRA_ID_ID: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
    AUTH_MICROSOFT_ENTRA_ID_SECRET: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
    AUTH_MICROSOFT_ENTRA_ID_ISSUER: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
    AUTH_TRUST_HOST: process.env.AUTH_TRUST_HOST,
    DATABASE_URL: process.env.DATABASE_URL,
    HOWLX_API_URL: process.env.HOWLX_API_URL,
    NODE_ENV: process.env.NODE_ENV,
    
    //NEXT_PUBLIC_GEMINI_API_KEY: process.env.NEXT_PUBLIC_GEMINI_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    JWT_SECRET: process.env.JWT_SECRET,

  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  /**
   * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
   * `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});