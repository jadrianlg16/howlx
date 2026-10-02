"use client";
import { useState } from "react";
import {
  X,
  MessageSquare,
  ListChecks,
  SmilePlus,
  HeartPulse,
  FileText,
  User,
  Calendar,
  Clock,
} from "lucide-react";
// `calls.duration` is SECONDS; these two rows printed it as minutes, so a
// two-minute call read "126 min".
import { formatDurationFromSeconds } from "@/app/utils/dates";

// ESTA MAL ESTO DEBERÍA IMPORTAR DEL MODEL QUE YA HICE
// Assuming ClientInsight is defined elsewhere or this is its definition for this component
interface ClientInsight {
  clientName: string;
  lastContact: Date;
  summary: string;
  keyEmotions: string[];
  commonTopics: string[];
  recommendation: string;
  reports: {
    id: string;
    name: string;
    date: Date;
    duration: number;
    report: {
      sentiment: string;
      rating: number;
      summary: string;
      feedback: string;
      keyTopics: string[];
      emotions: string[];
    };
    transcript?: {
      speaker: string;
      text: string;
    }[];
  }[];
}

// NEW INTERFACE: Define the type for the data passed to onCallSelect
interface SelectedCallData {
  id: string;
  name: string;
  date: Date;
  duration: number;
  clientName: string;
  report: ClientInsight["reports"][number]["report"];
}

export default function EnhancedClientInsight({
  clientInsight,
  onCallSelect,
}: {
  clientInsight: ClientInsight;
  onCallSelect?: (callData: SelectedCallData) => void; // FIX: Changed 'any' to SelectedCallData
}) {
  const [selectedReport, setSelectedReport] = useState<
    ClientInsight["reports"][number] | null
  >(null);
  const [showReportModal, setShowReportModal] = useState(false);

  // If no client insight data is available yet
  if (!clientInsight) {
    return (
      <div className="h-full rounded-2xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
        <div className="flex h-full items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#B351FF]/20 to-purple-200/50">
              <User className="h-8 w-8 text-[#B351FF]" />
            </div>
            <p className="font-medium text-gray-500">
              No hay datos del cliente disponibles
            </p>
            <p className="text-sm text-gray-400">
              Inicia una conversación para obtener insights
            </p>
          </div>
        </div>
      </div>
    );
  }

  const handleReportClick = (report: ClientInsight["reports"][number]) => {
    setSelectedReport(report);
    setShowReportModal(true);

    // If onCallSelect is provided, call it with the report data
    if (onCallSelect) {
      onCallSelect({
        id: report.id,
        name: report.name,
        date: report.date,
        duration: report.duration,
        clientName: clientInsight.clientName,
        report: report.report,
      });
    }
  };

  const closeReportModal = () => {
    setShowReportModal(false);
  };

  // Función para manejar el click en el backdrop
  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      closeReportModal();
    }
  };

  // Format the date
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("es-ES", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  // REMOVED: getSentimentColor function as it was unused per lint warning
  // const getSentimentColor = (sentiment: string) => {
  //   if (!sentiment) return 'text-gray-500';
  //   switch (sentiment.toLowerCase()) {
  //     case 'positivo':
  //     case 'positive':
  //       return 'text-green-600';
  //     case 'negativo':
  //     case 'negative':
  //       return 'text-red-600';
  //     default:
  //       return 'text-yellow-600';
  //   }
  // };

  // Get rating color
  const getRatingColor = (rating: number) => {
    if (rating >= 8) return "text-green-600";
    if (rating >= 6) return "text-yellow-600";
    return "text-red-600";
  };

  // Get rating emoji
  // const getRatingEmoji = (rating: number) => {
  //   if (rating >= 8) return '😃';
  //   if (rating >= 6) return '😐';
  //   return '😞';
  // };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200/50 bg-white/80 shadow-xl backdrop-blur-sm">
      {/* Header with client name and last contact */}
      <div className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] p-6 text-white">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="mb-1 text-xl font-semibold">
              {clientInsight.clientName}
            </h2>
            <span className="flex items-center gap-2 text-sm text-purple-100">
              <Calendar className="h-4 w-4" />
              Último contacto:{" "}
              {formatDate(clientInsight.lastContact.toISOString())}
            </span>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/20">
            <User className="h-6 w-6 text-white" />
          </div>
        </div>
      </div>

      {/* Main content area */}
      <div className="flex-1 overflow-y-auto p-6">
        {/* Client Information */}
        <div className="mb-6 rounded-xl border border-purple-200/50 bg-gradient-to-r from-purple-50 to-purple-100/50 p-6">
          <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
            <User className="h-5 w-5 text-[#B351FF]" />
            Información del Cliente
          </h3>
          <div className="text-sm">
            <span className="text-gray-500">Cliente:</span>
            <span className="ml-2 font-medium">{clientInsight.clientName}</span>
          </div>
        </div>

        {/* Summary section */}
        <div className="mb-6 rounded-xl border border-gray-200/50 bg-white/60 p-6 shadow-sm backdrop-blur-sm">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
            <FileText className="h-5 w-5 text-[#B351FF]" />
            Resumen
          </h3>
          <p className="leading-relaxed text-gray-600">
            {clientInsight.summary}
          </p>
        </div>

        {/* Two-column layout for emotions and topics */}
        <div className="mb-6 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Key Emotions */}
          <div className="rounded-xl border border-gray-200/50 bg-white/60 p-6 shadow-sm backdrop-blur-sm">
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
              <SmilePlus className="h-5 w-5 text-[#B351FF]" />
              Emociones Principales
            </h3>
            <div className="flex flex-wrap gap-2">
              {clientInsight.keyEmotions.map((emotion, index) => (
                <span
                  key={index}
                  className="rounded-xl border border-purple-200/50 bg-gradient-to-r from-purple-100 to-purple-200/50 px-3 py-2 text-sm font-medium text-purple-800 transition-all hover:shadow-sm"
                >
                  {emotion}
                </span>
              ))}
            </div>
          </div>

          {/* Common Topics */}
          <div className="rounded-xl border border-gray-200/50 bg-white/60 p-6 shadow-sm backdrop-blur-sm">
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
              <ListChecks className="h-5 w-5 text-[#B351FF]" />
              Temas Comunes
            </h3>
            <div className="flex flex-wrap gap-2">
              {clientInsight.commonTopics.map((topic, index) => (
                <span
                  key={index}
                  className="rounded-xl border border-blue-200/50 bg-gradient-to-r from-blue-100 to-blue-200/50 px-3 py-2 text-sm font-medium text-blue-800 transition-all hover:shadow-sm"
                >
                  {topic}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Recommendation section */}
        <div className="mb-6 rounded-xl border border-gray-200/50 bg-white/60 p-6 shadow-sm backdrop-blur-sm">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
            <HeartPulse className="h-5 w-5 text-[#B351FF]" />
            Recomendación
          </h3>
          <div className="rounded-xl border border-green-200/50 bg-gradient-to-r from-green-50 to-emerald-50/50 p-6">
            <div className="prose prose-sm max-w-none text-gray-700">
              {clientInsight.recommendation
                .split("\n\n")
                .map((paragraph, idx) => {
                  // Check if it's a header
                  if (paragraph.startsWith("**") && paragraph.endsWith("**")) {
                    return (
                      <h4
                        key={idx}
                        className="mb-2 mt-3 font-semibold text-green-800"
                      >
                        {paragraph.replace(/\*\*/g, "")}
                      </h4>
                    );
                  }

                  // List items
                  if (paragraph.includes("*   ")) {
                    const items = paragraph.split("*   ").filter(Boolean);
                    return (
                      <ul key={idx} className="mt-2 list-disc pl-5">
                        {items.map((item, itemIdx) => (
                          <li key={itemIdx} className="text-sm">
                            {item}
                          </li>
                        ))}
                      </ul>
                    );
                  }

                  // Regular paragraph
                  return (
                    <p key={idx} className="text-sm leading-relaxed">
                      {paragraph}
                    </p>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Reports section */}
        <div className="rounded-xl border border-gray-200/50 bg-white/60 p-6 shadow-sm backdrop-blur-sm">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
            <MessageSquare className="h-5 w-5 text-[#B351FF]" />
            Reportes ({clientInsight.reports.length})
          </h3>
          <div className="space-y-3">
            {clientInsight.reports.map((report) => (
              <div
                key={report.id}
                onClick={() => handleReportClick(report)}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-gray-200/50 bg-white/40 p-4 backdrop-blur-sm transition-all duration-200 hover:scale-[1.02] hover:bg-gradient-to-r hover:from-[#B351FF]/5 hover:to-purple-50/50 hover:shadow-md"
              >
                <div className="flex items-center space-x-3">
                  <div className="flex-shrink-0 rounded-xl bg-gradient-to-br from-[#B351FF]/20 to-purple-200/50 p-3">
                    <MessageSquare className="h-5 w-5 text-[#B351FF]" />
                  </div>
                  <div>
                    <p className="font-medium text-gray-800">{report.name}</p>
                    <div className="flex items-center gap-3 text-sm text-gray-500">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatDate(report.date.toISOString())}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDurationFromSeconds(report.duration)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${
                      report.report.sentiment?.toLowerCase() === "positivo" ||
                      report.report.sentiment?.toLowerCase() === "positive"
                        ? "border-green-200/50 bg-green-100/80 text-green-800"
                        : report.report.sentiment?.toLowerCase() ===
                              "negativo" ||
                            report.report.sentiment?.toLowerCase() ===
                              "negative"
                          ? "border-red-200/50 bg-red-100/80 text-red-800"
                          : "border-yellow-200/50 bg-yellow-100/80 text-yellow-800"
                    }`}
                  >
                    {report.report.sentiment}
                  </span>
                  <span
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${getRatingColor(report.report.rating)} ${
                      report.report.rating >= 8
                        ? "border-green-200/50 bg-green-100/80"
                        : report.report.rating >= 6
                          ? "border-yellow-200/50 bg-yellow-100/80"
                          : "border-red-200/50 bg-red-100/80"
                    }`}
                  >
                    {report.report.rating}/10
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Enhanced Responsive Report Modal */}
      {showReportModal && selectedReport && (
        <>
          <div
            className="animate-fadeIn fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
            onClick={handleBackdropClick}
          ></div>
          <div className="animate-scaleIn fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
            <div className="flex h-full max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-gray-200/50 bg-white/95 shadow-2xl backdrop-blur-md sm:max-h-[90vh]">
              {/* Header del Modal - Fixed */}
              <div className="flex flex-shrink-0 items-center justify-between rounded-t-2xl bg-gradient-to-r from-[#B351FF] to-[#9d44e8] p-4 text-white sm:p-6">
                <div className="mr-4 min-w-0 flex-1">
                  <h2 className="truncate text-xl font-semibold sm:text-2xl">
                    {selectedReport.name}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-purple-100 sm:gap-4 sm:text-sm">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {formatDate(selectedReport.date.toISOString())}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatDurationFromSeconds(selectedReport.duration)}
                    </span>
                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                        selectedReport.report.sentiment?.toLowerCase() ===
                          "positivo" ||
                        selectedReport.report.sentiment?.toLowerCase() ===
                          "positive"
                          ? "border-green-300/30 bg-green-100/20 text-green-200"
                          : selectedReport.report.sentiment?.toLowerCase() ===
                                "negativo" ||
                              selectedReport.report.sentiment?.toLowerCase() ===
                                "negative"
                            ? "border-red-300/30 bg-red-100/20 text-red-200"
                            : "border-yellow-300/30 bg-yellow-100/20 text-yellow-200"
                      }`}
                    >
                      {selectedReport.report.sentiment}
                    </span>
                  </div>
                </div>
                <button
                  onClick={closeReportModal}
                  className="flex-shrink-0 rounded-xl p-2 transition-colors hover:bg-white/20"
                >
                  <X className="h-5 w-5 sm:h-6 sm:w-6" />
                </button>
              </div>

              {/* Scrollable Content Area */}
              <div className="flex-1 overflow-y-auto">
                <div className="space-y-4 p-4 sm:space-y-6 sm:p-6">
                  {/* Summary and Feedback - Full Width Sections */}
                  <div className="space-y-4 sm:space-y-6">
                    {/* Summary */}
                    {selectedReport.report.summary && (
                      <div className="rounded-xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
                        <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
                          <FileText className="h-5 w-5 text-[#B351FF]" />
                          Resumen
                        </h3>
                        <div className="max-h-40 overflow-y-auto">
                          <p className="leading-relaxed text-gray-600">
                            {selectedReport.report.summary}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Feedback */}
                    {selectedReport.report.feedback && (
                      <div className="rounded-xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
                        <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
                          <MessageSquare className="h-5 w-5 text-[#B351FF]" />
                          Retroalimentación
                        </h3>
                        <div className="max-h-40 overflow-y-auto">
                          <p className="leading-relaxed text-gray-600">
                            {selectedReport.report.feedback}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Topics and Emotions - Responsive Grid */}
                  <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
                    {/* Key Topics */}
                    {selectedReport.report.keyTopics &&
                      selectedReport.report.keyTopics.length > 0 && (
                        <div className="rounded-xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
                          <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
                            <ListChecks className="h-5 w-5 text-[#B351FF]" />
                            Temas Clave
                          </h3>
                          <div className="max-h-32 overflow-y-auto">
                            <div className="flex flex-wrap gap-2">
                              {selectedReport.report.keyTopics.map(
                                (topic, index) => (
                                  <span
                                    key={index}
                                    className="rounded-xl border border-blue-200/50 bg-blue-100/80 px-3 py-1.5 text-sm font-medium text-blue-800"
                                  >
                                    {topic}
                                  </span>
                                ),
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                    {/* Emotions */}
                    {selectedReport.report.emotions &&
                      selectedReport.report.emotions.length > 0 && (
                        <div className="rounded-xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
                          <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
                            <SmilePlus className="h-5 w-5 text-[#B351FF]" />
                            Emociones
                          </h3>
                          <div className="max-h-32 overflow-y-auto">
                            <div className="flex flex-wrap gap-2">
                              {selectedReport.report.emotions.map(
                                (emotion, index) => (
                                  <span
                                    key={index}
                                    className="rounded-xl border border-purple-200/50 bg-purple-100/80 px-3 py-1.5 text-sm font-medium text-purple-800"
                                  >
                                    {emotion}
                                  </span>
                                ),
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                  </div>

                  {/* Rating */}
                  <div className="rounded-xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
                    <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
                      <HeartPulse className="h-5 w-5 text-[#B351FF]" />
                      Rating
                    </h3>
                    <p
                      className={`font-medium ${getRatingColor(selectedReport.report.rating)}`}
                    >
                      {selectedReport.report.rating}/10
                    </p>
                  </div>

                  {/* Transcript - With enhanced scrolling */}
                  {selectedReport.transcript &&
                    selectedReport.transcript.length > 0 && (
                      <div className="rounded-xl border border-gray-200/50 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
                        <h3 className="mb-4 flex items-center gap-2 font-semibold text-gray-800">
                          <MessageSquare className="h-5 w-5 text-[#B351FF]" />
                          Transcripción
                        </h3>
                        <div className="max-h-64 overflow-y-auto rounded-xl border border-gray-200/50 bg-gradient-to-br from-gray-50 to-gray-100/50 sm:max-h-80">
                          <div className="space-y-3 p-4">
                            {selectedReport.transcript.map((entry, index) => (
                              <div
                                key={index}
                                className={`rounded-xl border p-4 backdrop-blur-sm ${
                                  entry.speaker === "user"
                                    ? "ml-4 border-blue-200/50 bg-gradient-to-r from-blue-50/80 to-blue-100/50"
                                    : "mr-4 border-gray-200/50 bg-white/80"
                                }`}
                              >
                                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-600">
                                  {entry.speaker}
                                </p>
                                <p className="text-sm leading-relaxed text-gray-800">
                                  {entry.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="mt-3 rounded-lg bg-gray-50/50 py-2 text-center text-xs text-gray-500">
                          {selectedReport.transcript.length} mensajes en la
                          conversación
                        </div>
                      </div>
                    )}
                </div>
              </div>

              {/* Footer del Modal - Fixed */}
              <div className="flex-shrink-0 rounded-b-2xl border-t border-gray-200/50 bg-gray-50/50 p-4 sm:p-6">
                <div className="flex justify-end">
                  <button
                    onClick={closeReportModal}
                    className="rounded-xl px-6 py-3 font-medium text-gray-600 transition-all duration-200 hover:bg-purple-50 hover:text-[#B351FF]"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Global Styles for Animations */}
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
            transform: scale(0.95);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }

        .animate-fadeIn {
          animation: fadeIn 0.3s ease-out;
        }

        .animate-scaleIn {
          animation: scaleIn 0.3s ease-out;
        }
      `}</style>
    </div>
  );
}
