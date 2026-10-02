"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { getProviders, signIn } from "next-auth/react";
import toast from "react-hot-toast";

/**
 * Sign in with an identity provider, but only the ones that are configured.
 *
 * Entra ID is registered in `server/auth/config.ts` only when its three
 * environment variables are set, so the buttons come from next-auth's own
 * list of providers rather than being hardcoded. With nothing configured, the
 * block renders no buttons at all, and a provider configured later appears
 * without a code change.
 */

interface ProviderInfo {
  id: string;
  name: string;
}

/**
 * Logos we ship. A provider with no entry renders as a labelled button rather
 * than a broken image; drop a file in `public/images` and add it here.
 */
const LOGOS: Record<string, string> = {
  "microsoft-entra-id": "/images/msoft.png",
};

const LoginWith = ({ login }: { login?: boolean }) => {
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);

  useEffect(() => {
    let cancelled = false;

    void getProviders()
      .then((all) => {
        if (cancelled) return;
        setProviders(
          Object.values(all ?? {})
            // Credentials is the form above this block, not a button in it.
            .filter((provider) => provider.id !== "credentials")
            .map((provider) => ({ id: provider.id, name: provider.name })),
        );
      })
      .catch(() => {
        if (!cancelled) setProviders([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * No `router.push` afterwards: an OAuth sign-in navigates the browser away,
   * so the push either never ran or fought the redirect. If it fails we say so
   * — the previous handler swallowed the error into console.error, leaving a
   * button that visibly did nothing.
   */
  const handleSignIn = async (id: string) => {
    try {
      await signIn(id, { callbackUrl: "/main" });
    } catch (error) {
      toast.error(
        `No se pudo iniciar sesión: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  return (
    <>
      {providers !== null && providers.length > 0 && (
        <>
          <div className="flex w-full flex-row items-center justify-center gap-2 pb-3 pt-2">
            <div className="w-full border-b" />
            {/*
              These two labels were the wrong way round: the login card said
              "O regístrate con" over buttons that sign you in, and the signup
              card said "O inicia sesión con".
            */}
            <div className="text-nowrap text-center text-sm text-gray">
              {login ? "O inicia sesión con" : "O regístrate con"}
            </div>
            <div className="w-full border-b" />
          </div>

          <div className="flex w-full flex-row justify-center gap-3">
            {providers.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => void handleSignIn(provider.id)}
                className="flex w-full flex-row items-center justify-center gap-2 rounded-md border p-1.5 transition-colors hover:bg-bg-dark"
              >
                {LOGOS[provider.id] && (
                  <Image
                    src={LOGOS[provider.id]!}
                    alt=""
                    aria-hidden
                    width={20}
                    height={20}
                  />
                )}
                <span className="text-sm text-text-light">{provider.name}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <Link
        href={login ? "/auth?mode=signup" : "/auth?mode=login"}
        className="pt-8 text-center text-sm text-text-light"
      >
        {login ? "¿Nuevo en HowlX?" : "¿Ya tienes cuenta?"}
        <span className="pl-2 text-primary-light underline hover:text-primary-extralight">
          {login ? "Regístrate" : "Inicia sesión"}
        </span>
      </Link>
    </>
  );
};

export default LoginWith;
