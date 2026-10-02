"use client";

import { useState } from "react";
import Image from "next/image";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import RestrictedAccess from "@/app/_components/auth/restrictedAccess";

import DAContainer from "@/app/_components/SCD/DeepAnalisis/DAContainer";
import ClientInsightPanel from "@/app/_components/SCD/clientInsightPanel";
import FeedbackManagerPanel from "@/app/_components/SCD/feedbackManagerPanel";

const SCD = () => {
  /**
   * This page had no gate of its own. A signed-out visitor reached the hub and
   * got a bare red "Error: Usuario no autenticado o ID no disponible" from a
   * child panel instead of the app's own restricted-access screen.
   */
  const { status } = useSession();

  /** Which panel is currently displayed, or `null` for none. */
  const [activePanel, setActivePanel] = useState<string | null>(null);
  /** If `true`, the menu is collapsed into the floating button. */
  const [menuCollapsed, setMenuCollapsed] = useState<boolean>(false);

  /* --------------------------------------------------------------------- */
  /** Panels metadata – keep colours / images in one place. */
  const panels = [
    {
      id: "ClientInsight",
      title: "Client Insight",
      badge: "Smart Recommendations",
      description:
        "Personalised customer context built from previous interactions, emotional tone, and key topics—empowering agents with a single AI‑powered briefing per client.",
      image: "/images/sr.jpg",
      color: "purple",
    },
    {
      id: "FeedbackManager",
      title: "Feedback Manager",
      badge: "Smart Recommendations",
      description:
        "AI‑driven performance insights that compare customer satisfaction and behaviour over time—helping agents track progress and act on weekly feedback.",
      image: "/images/gc.jpg",
      color: "orange",
    },
    {
      id: "deep-analysis",
      title: "Deep Analysis",
      badge: "RAG Interface",
      description:
        "Advanced analytics dashboard with comprehensive data visualisation and performance metrics for strategic decision‑making.",
      image: "/images/da.jpg",
      color: "blue",
    },
  ] as const;

  /** Map theme‑colour → tailwind fragments. */
  const c = (k: "purple" | "orange" | "blue") => ({
    ring: {
      purple: "ring-purple-500",
      orange: "ring-orange-500",
      blue: "ring-blue-500",
    }[k],
    overlay: {
      purple: "bg-purple-500/20",
      orange: "bg-orange-500/20",
      blue: "bg-blue-500/20",
    }[k],
    badge: {
      purple: "bg-purple-500/80",
      orange: "bg-orange-500/80",
      blue: "bg-blue-500/80",
    }[k],
  });

  /* --------------------------------------------------------------------- */
  /** Open a panel and collapse the menu for more space. */
  const openPanel = (id: string) => {
    setActivePanel(id);
    setMenuCollapsed(true); // always give content maximum width when a panel is opened
  };

  /** Toggle menu collapsed state without touching activePanel. */
  const toggleMenu = () => setMenuCollapsed((v) => !v);

  /* --------------------------------------------------------------------- */
  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center text-gray-500">
        Cargando…
      </div>
    );
  }

  if (status !== "authenticated") {
    return <RestrictedAccess />;
  }

  return (
    <div className="relative flex h-[calc(100vh-4rem)] w-full flex-col bg-gray-50">
      {/* ───────── Floating *expand* icon (visible only when menuCollapsed) ───────── */}
      {menuCollapsed && (
        <button
          aria-label="Expand menu"
          onClick={toggleMenu}
          className="fixed left-4 top-48 z-50 rounded-full bg-white p-3 shadow-lg transition-colors hover:bg-gray-100"
        >
          <ChevronRight className="h-6 w-6 text-gray-700" />
        </button>
      )}

      {/* ───────── Centered menu grid (hidden while collapsed) ───────── */}
      {!menuCollapsed && (
        <aside className="flex w-full justify-center px-4 sm:px-6 md:px-8 lg:px-10">
          <div className="w-full max-w-5xl">
            {/* Collapse control row */}
            <div className="mb-4 flex justify-end">
              <button
                aria-label="Collapse menu"
                onClick={toggleMenu}
                className="rounded-xl bg-white/80 p-2 shadow transition hover:bg-white hover:shadow-md"
              >
                <ChevronLeft className="h-5 w-5 text-gray-600" />
              </button>
            </div>

            {/* Cards grid */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {panels.map(({ id, title, badge, description, image, color }) => {
                const colors = c(color as "purple" | "orange" | "blue");
                const isActive = activePanel === id;
                return (
                  <article
                    key={id}
                    aria-label={`${title} card`}
                    onClick={() => openPanel(id)}
                    className={`group relative cursor-pointer overflow-hidden rounded-2xl transition-transform duration-300 hover:scale-105 hover:shadow-xl ${
                      isActive ? `ring-4 ${colors.ring}` : ""
                    }`}
                  >
                    {/* Background */}
                    <div className="relative h-[520px] sm:h-[560px] md:h-[600px] lg:h-[640px]">
                      <Image
                        src={image}
                        alt=""
                        fill
                        sizes="(min-width: 768px) 33vw, 100vw"
                        className="object-cover"
                      />
                      <div className={`absolute inset-0 ${colors.overlay}`} />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

                      {/* Caption */}
                      <footer className="absolute inset-x-0 bottom-0 p-6 text-white">
                        <span
                          className={`mb-2 inline-block rounded-full px-3 py-1 text-sm font-medium ${colors.badge}`}
                        >
                          {badge}
                        </span>
                        <h3 className="mb-2 text-xl font-bold">{title}</h3>
                        <p className="text-sm leading-relaxed text-gray-200">
                          {description}
                        </p>
                      </footer>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </aside>
      )}

      {/* ───────── Active panel content (fills remaining space) ───────── */}
      {activePanel && (
        <main aria-live="polite" className="flex-1 overflow-auto">
          {activePanel === "deep-analysis" && <DAContainer />}
          {activePanel === "ClientInsight" && <ClientInsightPanel />}
          {activePanel === "FeedbackManager" && <FeedbackManagerPanel />}
        </main>
      )}

      {/* ───────── Empty‑state when no panel selected ───────── */}
      {/* {!activePanel && (
        <section className="flex-1 flex items-center justify-center">
          <div className="text-center p-12 bg-white/80 backdrop-blur rounded-2xl border border-gray-200 max-w-xl mx-auto">
            <div className="w-16 h-16 bg-gradient-to-br from-purple-100 to-purple-200 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <span className="text-3xl">🚀</span>
            </div>
            <h2 className="text-2xl font-bold mb-4 text-gray-900">Smart Call Diagnostics</h2>
            <p className="text-gray-600 leading-relaxed">
              Select a module above to get started with AI‑powered call analysis and customer insights.
            </p>
          </div>
        </section>
      )} */}

      {/* Global smooth‑scroll behaviour */}
      <style jsx global>{`
        * {
          scroll-behavior: smooth;
        }
      `}</style>
    </div>
  );
};

export default SCD;
