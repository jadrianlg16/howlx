"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { getProviders, signIn } from "next-auth/react";
import toast from "react-hot-toast";

/**
 * Sign in with an identity provider — but only the ones that exist.
 *
 * This block used to render a Microsoft button and a Google button
 * unconditionally, and both called `signIn("microsoft-entra-id")`: the Google
 * button signed in with Microsoft, and there has never been a Google provider
 * in `auth/config.ts` to sign in with. Entra ID itself is registered only when
 * its three environment variables are set, which they are not in the default
 * deployment, so in practice both buttons called a provider that did not
 * exist. The Microsoft button also pointed at `/images/msoft.png`, which is not
 * in `public/images` — a broken image next to a dead control.
 *
 * Asking next-auth what it actually offers means the buttons match reality, and
 * keep matching it if someone configures a provider later.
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
  google: "/images/google.webp",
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
          <div className="w-full flex flex-row items-center justify-center gap-2 pt-2 pb-3">
            <div className="w-full border-b" />
            {/*
              These two labels were the wrong way round: the login card said
              "O regístrate con" over buttons that sign you in, and the signup
              card said "O inicia sesión con".
            */}
            <div className="text-nowrap text-center text-gray text-sm">
              {login ? "O inicia sesión con" : "O regístrate con"}
            </div>
            <div className="w-full border-b" />
          </div>

          <div className="flex flex-row justify-center gap-3 w-full">
            {providers.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => void handleSignIn(provider.id)}
                className="w-full flex flex-row items-center justify-center gap-2 p-1.5 border rounded-md hover:bg-bg-dark transition-colors"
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
                <span className="text-text-light text-sm">{provider.name}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <Link
        href={login ? "/auth?mode=signup" : "/auth?mode=login"}
        className="text-text-light pt-8 text-sm text-center"
      >
        {login ? "¿Nuevo en HowlX?" : "¿Ya tienes cuenta?"}
        <span className="text-primary-light underline hover:text-primary-extralight pl-2">
          {login ? "Regístrate" : "Inicia sesión"}
        </span>
      </Link>
    </>
  );
};

export default LoginWith;
