"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { HelpCircle, X, Send, ArrowRight, BookOpen } from "lucide-react";
import { Markdown } from "@/app/_components/markdown";
import { scrollToEnd } from "@/app/utils/scrollWithin";

/**
 * Ask the application how to use the application.
 *
 * Grounded in a written guide that ships with the API, so it answers with what
 * the guide says or admits it does not know — never with an invented button
 * name, which is the failure mode that makes a help bot worse than no help at
 * all.
 *
 * The "take me there" buttons are not the model's idea. Each section of the
 * guide is tagged with the screen it describes, and the buttons come from the
 * sections that were retrieved. The model never emits a route, so it cannot
 * invent one.
 *
 * Hidden when signed out: every screen it can talk about is behind auth.
 */

interface Action {
  id: string;
  label: string;
  route: string;
}

interface Source {
  title: string;
  score: number;
}

interface Turn {
  question: string;
  answer: string | null;
  sources: Source[];
  actions: Action[];
  error?: string;
}

const STARTERS = [
  "¿Cómo analizo una llamada?",
  "¿Cómo dejo una nota en un momento de la llamada?",
  "¿Cuál es la diferencia entre calificación y satisfacción?",
  "¿Cómo cambio la rúbrica de evaluación?",
];

export default function HelpBot() {
  const { data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Within the conversation only, never the page around it.
    scrollToEnd(bottomRef.current);
  }, [turns, loading]);

  // Escape closes it, like every other panel a keyboard user expects to close.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!session?.user) return null;

  const ask = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    setQuestion("");
    setLoading(true);
    setTurns((prev) => [
      ...prev,
      { question: trimmed, answer: null, sources: [], actions: [] },
    ]);

    try {
      const response = await fetch("/backend/help/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });

      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: unknown }) => body?.detail)
          .catch(() => null);
        throw new Error(
          typeof detail === "string" ? detail : `HTTP ${response.status}`,
        );
      }

      const data = (await response.json()) as {
        answer: string;
        sources: Source[];
        actions: Action[];
      };

      setTurns((prev) =>
        prev.map((turn, index) =>
          index === prev.length - 1
            ? {
                ...turn,
                answer: data.answer,
                sources: data.sources,
                actions: data.actions,
              }
            : turn,
        ),
      );
    } catch (error) {
      setTurns((prev) =>
        prev.map((turn, index) =>
          index === prev.length - 1
            ? {
                ...turn,
                answer: null,
                error: error instanceof Error ? error.message : String(error),
              }
            : turn,
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const go = (route: string) => {
    setOpen(false);
    router.push(route);
  };

  // The workspace ends in the assistant's input, whose send button sits in this
  // very corner.
  const raised = pathname === "/main";

  return (
    <>
      {/* Launcher. Bottom-right, above everything, out of the way of content. */}
      <button
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Cerrar la ayuda" : "Abrir la ayuda"}
        className={`fixed right-4 z-[60] flex h-12 w-12 items-center justify-center rounded-full bg-primary text-white shadow-lg transition-transform hover:bg-purple-600 active:scale-95 ${raised ? "bottom-20" : "bottom-4"}`}
      >
        {open ? <X size={20} /> : <HelpCircle size={22} />}
      </button>

      {open && (
        // Full width on a phone, a panel on a desktop. The primary device is
        // the phone, so the narrow case is the default and md widens it.
        <div
          className={`fixed inset-x-2 z-[59] flex max-h-[70vh] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl md:inset-x-auto md:right-4 md:w-[26rem] ${raised ? "bottom-36" : "bottom-20"}`}
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-gray-100 px-4 py-3">
            <BookOpen size={16} className="text-primary" />
            <span className="text-sm font-semibold text-gray-800">
              Ayuda de HowlX
            </span>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {turns.length === 0 && (
              <div>
                <p className="mb-3 text-sm text-gray-600">
                  Pregúntame cómo usar la aplicación. Respondo con la guía, y si
                  algo no está en ella te lo digo en vez de inventarlo.
                </p>
                <div className="space-y-2">
                  {STARTERS.map((starter) => (
                    <button
                      key={starter}
                      onClick={() => void ask(starter)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:border-purple-200 hover:bg-purple-50"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {turns.map((turn, index) => (
              <div key={index} className="space-y-2">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-lg rounded-br-none bg-purple-500 px-3 py-2 text-sm text-white">
                    {turn.question}
                  </div>
                </div>

                {turn.error ? (
                  <div className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-600">
                    {turn.error}
                  </div>
                ) : turn.answer === null ? (
                  <div className="text-sm text-gray-400">
                    Buscando en la guía…
                  </div>
                ) : (
                  <div className="rounded-lg rounded-bl-none bg-gray-50 p-3 text-sm text-gray-800">
                    <Markdown>{turn.answer}</Markdown>

                    {turn.actions.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {turn.actions.map((action) => (
                          <button
                            key={action.id}
                            onClick={() => go(action.route)}
                            className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-white px-3 py-1.5 text-xs font-medium text-purple-700 hover:bg-purple-50"
                          >
                            {action.label}
                            <ArrowRight size={12} />
                          </button>
                        ))}
                      </div>
                    )}

                    {turn.sources.length > 0 && (
                      <p className="mt-3 text-[11px] text-gray-400">
                        Guía:{" "}
                        {turn.sources.map((source) => source.title).join(" · ")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void ask(question);
            }}
            className="flex shrink-0 items-center gap-2 border-t border-gray-100 p-3"
          >
            <input
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="¿Cómo…?"
              maxLength={500}
              className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-purple-500"
            />
            <button
              type="submit"
              disabled={!question.trim() || loading}
              className="rounded-lg bg-primary p-2 text-white hover:bg-purple-600 disabled:opacity-40"
              aria-label="Preguntar"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
