"use client";

import { useState } from "react";
import { api } from "@/trpc/react";
import EnhancedClientInsight from "@/app/_components/sr/EnhancedClientInsight";
import type { ClientInsight } from "@/app/utils/types/ClientInsight";
import { Brain, Sparkles, Send, MessageCircle, User, X } from "lucide-react";
import { Markdown } from "@/app/_components/markdown";
import { LoadingAnimation } from "@/app/_components/loadingAnimation";

/**
 * Client Insight: a pre-call briefing on one client, built from their
 * analysed calls.
 *
 * Two ways in share one code path (`runInsight`): the chat box on the right,
 * where the model resolves a free-text name to a client id, and the client
 * picker behind the card on the left.
 */
export default function ClientInsightPanel() {
  const [chatHistory, setChatHistory] = useState<string[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientInsight, setClientInsight] = useState<ClientInsight | null>(
    null,
  );
  const [insightError, setInsightError] = useState<string | null>(null);
  const [showPopup, setShowPopup] = useState(false);

  const chatMutation = api.clientResolver.conversationalResolve.useMutation();
  const insightMutation = api.clientInsight.getClientInsight.useMutation();

  /** Every client the caller can see, for the picker below. */
  const { data: pickerClients } = api.companyClient.getAll.useQuery();

  /** Run the insight for one client id. */
  const runInsight = (id: number) => {
    setClientId(String(id));
    setClientInsight(null);
    setInsightError(null);

    insightMutation.mutate(
      { id },
      {
        onError: (err) => {
          setClientInsight(null);
          setInsightError(
            /No calls found/i.test(err.message)
              ? "Este cliente todavía no tiene llamadas analizadas, así que no hay nada que resumir."
              : `No se pudo generar el análisis: ${err.message}`,
          );
        },
        onSuccess: (insight) => {
          const transformedInsight: ClientInsight = {
            ...insight,
            reports: insight.reports.map((report) => ({
              id: report.id.toString(),
              name: report.name,
              date: report.date,
              duration: report.duration,
              report: {
                sentiment: report.report.sentiment,
                rating: report.report.rating,
                summary: report.report.summary,
                feedback: report.report.feedback,
                keyTopics: report.report.keyTopics,
                emotions: report.report.emotions,
              },
              transcript: report.transcript?.map((t) => ({
                speaker: t.speaker,
                text: t.text,
              })),
            })),
          };
          setClientInsight(transformedInsight);
        },
      },
    );
  };

  const handleChatMessage = async () => {
    if (!chatInput.trim()) return;

    setChatHistory((prev) => [...prev, `Tú: ${chatInput}`]);
    setInsightError(null);

    chatMutation.mutate(
      { message: chatInput },
      {
        onError: (err) => {
          setChatHistory((prev) => [
            ...prev,
            `AI: No se pudo procesar la consulta (${err.message}).`,
          ]);
        },
        onSuccess: (res) => {
          setChatInput("");

          try {
            const parsed = JSON.parse(res.response);
            // The resolver replies with JSON; fall back to the raw text if it is not.
            const message = parsed.message
              ? String(parsed.message)
              : String(res.response);

            setChatHistory((prev) => [...prev, `AI: ${message}`]);

            if (parsed?.type === "client" && parsed?.id) {
              runInsight(parsed.id);
            }
          } catch {
            setChatHistory((prev) => [...prev, `AI: ${String(res.response)}`]);
          }
        },
      },
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleChatMessage();
    }
  };

  const handleCardClick = () => {
    setShowPopup(true);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-purple-50/30">
      {/* Stacks below md: a fixed-width chat column beside the insight panel
          leaves neither usable on a phone. */}
      <div className="mx-auto flex h-auto w-full max-w-7xl flex-col gap-4 px-4 pt-6 md:h-[calc(100vh-var(--navbar-height,0px))] md:flex-row md:gap-6 md:px-6">
        {/* LEFT PANEL - Client Insights */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Page Header */}
          <div className="mb-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="rounded-2xl bg-gradient-to-br from-[#B351FF] to-[#9d44e8] p-3 shadow-lg">
                <Brain className="h-8 w-8 text-white" />
              </div>
              <div>
                <h1 className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] bg-clip-text text-3xl font-bold text-transparent">
                  Smart Recommendations
                </h1>
                <p className="text-gray-600">
                  AI-powered client insights and analysis
                </p>
              </div>
            </div>
          </div>

          {/* Animated Client Insight Card */}
          <div
            className="group relative mb-6 cursor-pointer overflow-hidden rounded-2xl border border-purple-200/50 bg-white/80 p-6 shadow-xl backdrop-blur-sm transition-all duration-300 hover:scale-[1.02] hover:shadow-2xl"
            onClick={handleCardClick}
          >
            {/* Animated background gradient */}
            <div className="absolute inset-0 bg-gradient-to-r from-[#B351FF]/5 via-purple-100/30 to-[#B351FF]/5 opacity-0 transition-opacity duration-500 group-hover:opacity-100" />

            {/* Floating particles effect */}
            <div className="absolute inset-0 overflow-hidden">
              <div
                className="animate-float-1 absolute h-2 w-2 rounded-full bg-[#B351FF]/20"
                style={{ top: "20%", left: "10%" }}
              />
              <div
                className="animate-float-2 absolute h-1 w-1 rounded-full bg-purple-400/30"
                style={{ top: "60%", left: "80%" }}
              />
              <div
                className="animate-float-3 absolute h-3 w-3 rounded-full bg-[#B351FF]/10"
                style={{ top: "80%", left: "20%" }}
              />
            </div>

            {/* Moving shine effect */}
            <div className="absolute inset-0 overflow-hidden rounded-2xl">
              <div className="absolute -left-full h-full w-1/3 skew-x-12 bg-gradient-to-r from-transparent via-white/20 to-transparent transition-all duration-1000 group-hover:left-full" />
            </div>

            {/* Content */}
            <div className="relative z-10 flex items-center">
              <div className="mr-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#B351FF]/20 to-purple-200/50 transition-transform duration-300 group-hover:scale-110">
                <Sparkles className="h-8 w-8 animate-pulse text-[#B351FF]" />
              </div>
              <div className="flex-1">
                <h2 className="mb-1 text-xl font-semibold text-gray-900">
                  Client Insight Dashboard
                </h2>
                <p className="text-gray-600">
                  Elige un cliente y genera su resumen previo a la llamada
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-2 w-2 animate-pulse rounded-full bg-[#B351FF]" />
                  <span className="text-sm font-medium text-[#B351FF]">
                    AI-Powered Analysis
                  </span>
                </div>
              </div>
              <div className="text-gray-400 transition-colors duration-300 group-hover:text-[#B351FF]">
                <svg
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </div>
            </div>
          </div>

          {/* Client ID Display */}
          {clientId && (
            <div className="mb-6 rounded-xl border border-[#B351FF]/20 bg-[#B351FF]/10 p-4">
              <div className="flex items-center gap-2">
                <User className="h-5 w-5 text-[#B351FF]" />
                <span className="font-medium text-[#B351FF]">
                  Client ID: {clientId}
                </span>
              </div>
            </div>
          )}

          {/* Enhanced Client Insight Loading */}
          {insightMutation.isPending && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-gray-200/50 bg-white/80 p-8 shadow-xl backdrop-blur-sm">
              <div className="mb-6">
                <LoadingAnimation alt="Generando el análisis del cliente" />
              </div>
              <h4 className="mb-2 text-lg font-semibold text-gray-900">
                Cargando análisis de cliente
              </h4>
              <p className="mb-1 text-gray-600">
                La IA está procesando los datos del cliente
              </p>
              <p className="text-sm text-gray-400">
                Esto puede tomar unos segundos...
              </p>
            </div>
          )}

          {insightError && !insightMutation.isPending && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
              <h4 className="mb-1 text-base font-semibold text-red-800">
                Análisis no disponible
              </h4>
              <p className="text-sm text-red-700">{insightError}</p>
            </div>
          )}

          {/* Enhanced Client Insight Display */}
          {clientInsight && (
            <div className="flex-1 overflow-hidden rounded-2xl border border-gray-200/50 bg-white/80 shadow-xl backdrop-blur-sm">
              <EnhancedClientInsight clientInsight={clientInsight} />
            </div>
          )}
        </div>

        {/* RIGHT PANEL - AI Chat */}
        <div className="flex min-h-[24rem] w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-gray-200/50 bg-white/80 shadow-xl backdrop-blur-sm md:w-96">
          {/* Chat Header */}
          <div className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <MessageCircle className="h-6 w-6" />
              <div>
                <h2 className="text-xl font-semibold">Howl AI Assistant</h2>
                <p className="text-sm text-purple-100">
                  Smart Recommendations & Client Insights
                </p>
              </div>
            </div>
          </div>

          {/* Chat Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto bg-gray-50/50 p-6">
            {chatHistory.length === 0 ? (
              <div className="py-8 text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#B351FF]/20 to-purple-200/50">
                  <Brain className="h-8 w-8 text-[#B351FF]" />
                </div>
                <h3 className="mb-2 text-lg font-semibold text-gray-900">
                  Ready to Help
                </h3>
                <p className="text-sm text-gray-600">
                  Start a conversation to get AI-powered insights about your
                  clients
                </p>
              </div>
            ) : (
              chatHistory.map((msg, idx) => {
                const isUser = msg.startsWith("Tú:");
                const cleanMessage = msg.replace(/^(Tú:|AI:)\s*/, "");

                return (
                  <div
                    key={idx}
                    className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-2xl p-4 ${
                        isUser
                          ? "ml-4 bg-gradient-to-r from-[#B351FF] to-[#9d44e8] text-white"
                          : "mr-4 border border-gray-200 bg-white text-gray-800 shadow-sm"
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap text-sm leading-relaxed">
                          {cleanMessage}
                        </p>
                      ) : (
                        <Markdown className="text-gray-700">
                          {cleanMessage}
                        </Markdown>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Typing indicator when loading */}
            {chatMutation.isPending && (
              <div className="flex justify-start">
                <div className="mr-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center space-x-2">
                    <div className="h-2 w-2 animate-bounce rounded-full bg-[#B351FF]" />
                    <div className="h-2 w-2 animate-bounce rounded-full bg-[#B351FF] delay-100" />
                    <div className="h-2 w-2 animate-bounce rounded-full bg-[#B351FF] delay-200" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Chat Input */}
          <div className="border-t border-gray-200/50 bg-white/50 p-6">
            <div className="flex gap-3">
              <div className="relative flex-1">
                <textarea
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about clients, insights, or recommendations..."
                  className="w-full resize-none rounded-xl border-2 border-gray-200 bg-white/80 p-4 pr-12 backdrop-blur-sm transition-all focus:border-[#B351FF] focus:outline-none focus:ring-2 focus:ring-[#B351FF]/20"
                  rows={2}
                  disabled={chatMutation.isPending}
                />
                <div className="absolute bottom-3 right-3 text-xs text-gray-400">
                  {chatInput.length}/500
                </div>
              </div>
              <button
                onClick={handleChatMessage}
                disabled={!chatInput.trim() || chatMutation.isPending}
                className="flex items-center justify-center rounded-xl bg-gradient-to-r from-[#B351FF] to-[#9d44e8] p-4 text-white transition-all duration-200 hover:scale-105 hover:from-[#9d44e8] hover:to-[#8b3dd9] hover:shadow-lg disabled:scale-100 disabled:cursor-not-allowed disabled:from-gray-300 disabled:to-gray-300 disabled:shadow-none"
              >
                <Send className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Enhanced Popup Modal */}
      {showPopup && (
        <>
          {/* Backdrop */}
          <div
            className="animate-fadeIn fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowPopup(false)}
          />

          {/* The client picker: the direct way into the briefing. */}
          <div className="animate-scaleIn fixed left-1/2 top-1/2 z-50 mx-4 w-full max-w-md -translate-x-1/2 -translate-y-1/2 transform rounded-3xl border border-gray-200 bg-white/95 p-8 shadow-2xl backdrop-blur-md">
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#B351FF] to-[#9d44e8]">
              <Sparkles className="h-7 w-7 text-white" />
            </div>

            <h3 className="mb-1 text-xl font-bold text-gray-900">
              Elige un cliente
            </h3>
            <p className="mb-5 text-sm text-gray-600">
              Genera su resumen previo a la llamada a partir de las llamadas ya
              analizadas.
            </p>

            <div className="-mx-2 max-h-72 overflow-y-auto">
              {pickerClients?.length ? (
                pickerClients.map((client) => (
                  <button
                    key={client.id}
                    onClick={() => {
                      runInsight(client.id);
                      setShowPopup(false);
                    }}
                    className="w-full rounded-xl px-4 py-3 text-left transition-colors hover:bg-purple-50"
                  >
                    <div className="text-sm font-medium text-gray-900">
                      {client.firstname} {client.lastname}
                    </div>
                    <div className="text-xs text-gray-500">
                      {client.company?.name ?? "Sin empresa"}
                    </div>
                  </button>
                ))
              ) : (
                <p className="px-4 py-6 text-center text-sm text-gray-500">
                  Todavía no hay clientes registrados.
                </p>
              )}
            </div>

            {/* Close button for popup */}
            <button
              className="absolute right-4 top-4 rounded-xl p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
              onClick={() => setShowPopup(false)}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </>
      )}

      {/* Enhanced CSS Animations */}
      <style jsx global>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes scaleIn {
          from {
            opacity: 0;
            transform: translate(-50%, -50%) scale(0.9);
          }
          to {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1);
          }
        }

        @keyframes float-1 {
          0%,
          100% {
            transform: translateY(0px) rotate(0deg);
          }
          50% {
            transform: translateY(-10px) rotate(180deg);
          }
        }

        @keyframes float-2 {
          0%,
          100% {
            transform: translateY(0px) rotate(0deg);
          }
          50% {
            transform: translateY(-8px) rotate(-180deg);
          }
        }

        @keyframes float-3 {
          0%,
          100% {
            transform: translateY(0px) rotate(0deg);
          }
          50% {
            transform: translateY(-12px) rotate(90deg);
          }
        }

        .animate-fadeIn {
          animation: fadeIn 0.3s ease-out;
        }

        .animate-scaleIn {
          animation: scaleIn 0.3s ease-out;
        }

        .animate-float-1 {
          animation: float-1 6s infinite ease-in-out;
        }

        .animate-float-2 {
          animation: float-2 8s infinite ease-in-out;
        }

        .animate-float-3 {
          animation: float-3 7s infinite ease-in-out;
        }
      `}</style>
    </div>
  );
}
