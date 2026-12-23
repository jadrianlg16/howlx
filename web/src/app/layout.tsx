import "@/styles/globals.css";
import "@/styles/fonts.css";
import { SessionProvider } from "next-auth/react";

import { GeistSans } from "geist/font/sans";
import { type Metadata } from "next";

import { TRPCReactProvider } from "@/trpc/react";
import NavBar from "./_components/nav/navBar";
import { Toaster } from "react-hot-toast";
import HelpBot from "./_components/help/helpBot";

/**
 * Every page renders per request. The Content-Security-Policy allows only
 * scripts carrying that response's nonce (see middleware.ts), and Next.js can
 * stamp the nonce only on a page it renders for the request; a page
 * prerendered at build time would ship scripts the browser then refuses.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "HowlX",
  description:
    "Analiza llamadas de atención a clientes: transcripción con hablantes, reporte y métricas.",
  icons: [{ rel: "icon", url: "/favicon.ico" }],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="es"
      className={`${GeistSans.variable} w-full font-main font-light`}
    >
      <body suppressHydrationWarning className="bg-bg text-text">
        <Toaster />
        <SessionProvider>
          <NavBar />
          <main className="">
            <TRPCReactProvider>{children}</TRPCReactProvider>
          </main>
          {/* Available on every screen, because "how do I do this" is asked
              wherever the person happens to be stuck. Renders nothing when
              signed out. */}
          <HelpBot />
        </SessionProvider>
      </body>
    </html>
  );
}
