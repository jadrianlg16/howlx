"use client";

import React, { useState, useEffect, useRef } from "react";

import {
  FileText,
  MessageSquare,
  ListChecks,
  SmilePlus,
  HeartPulse,
  ArrowRightLeft,
  AlertTriangle,
  Edit2,
  Check,
  CheckCircle2,
  Download,
  StickyNote,
  FileDown,
} from "lucide-react";
import type { Report, TranscriptEntry, FileData } from "@/app/utils/types/main";
import {
  formatCallDate,
  parseCallDate,
  parseDurationToSeconds,
} from "@/app/utils/dates";
import { formatScore } from "@/app/utils/reportMarkdown";
import { describeSentiment } from "@/app/utils/sentiment";
import { ReportSection } from "../reportSection";
import TranscriptSection from "../transcriptSection";
import { NotesPanel } from "../notesPanel";
import { downloadMarkdown, downloadPdf } from "./reportExport";
import { api } from "@/trpc/react";
import toast from "react-hot-toast";

interface Props {
  report: Report;
  file: FileData;
  transcript: TranscriptEntry[];
  title: string;
  onTitleChange: (newTitle: string) => void;
  type: string;
  /** The call was filed in the database under this id. */
  onSaved: (callId: number) => void;
}

/** What each tab is called, for export filenames and headers. */
const TAB_LABELS = {
  report: "Reporte de Llamada",
  transcript: "Transcripción Completa",
  notes: "Notas",
} as const;

/* -------------------------------------------------------------------------- */
/*                               Component                                    */
/* -------------------------------------------------------------------------- */

export const ReportDisplay: React.FC<Props> = ({
  report,
  file,
  transcript,
  title,
  onTitleChange,
  type,
  onSaved,
}) => {
  const [activeTab, setActiveTab] = useState<"report" | "transcript" | "notes">(
    "report",
  );

  /**
   * Which call the notes belong to.
   *
   * A workspace file is either a fresh analysis, whose id is the API's uuid
   * hex, or a call opened from the database, whose id is `saved-<n>`. Only the
   * second kind has a row to hang notes on — until this session saves one, in
   * which case `file.savedCallId` carries the new id so the reviewer can
   * annotate what they just filed without reopening it.
   */
  const [draftAnchor, setDraftAnchor] = useState<number | null>(null);
  const [highlightSeconds, setHighlightSeconds] = useState<number | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [reportTitle, setReportTitle] = useState(title);
  const [isDownloading, setIsDownloading] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // By id: two clients can share a name, and the call must go to the right one.
  const [selectedClient, setSelectedClient] = useState<string>("");
  const [selectedCompany, setSelectedCompany] = useState<string>("");

  const savedCallId = file.id.startsWith("saved-")
    ? Number(file.id.slice("saved-".length))
    : file.savedCallId;
  const callId =
    Number.isFinite(savedCallId) && savedCallId ? savedCallId : null;

  /* Queries ---------------------------------------------------------------- */
  const { data: clients } = api.companyClient.getAll.useQuery();
  const { data: companies } = api.company.getAll.useQuery();
  const { data: consultant_id } = api.user.getConsultantId.useQuery();
  const { data: notes } = api.notes.listForCall.useQuery(callId ?? 0, {
    enabled: callId !== null,
  });

  /* State derived from queries -------------------------------------------- */
  const [filteredClients, setFilteredClients] = useState<
    typeof clients | undefined
  >(undefined);

  /* Mutation -------------------------------------------------------------- */
  const createCall = api.calls.createCall.useMutation({
    onSuccess: async (data) => {
      const callResult = await data.result;
      // Remember the row we just wrote so the Notas tab becomes usable
      // immediately, instead of only after the call is reopened from the
      // sidebar.
      onSaved(callResult.id);
      toast.success(
        `Llamada ${callResult.name || "sin nombre"} ${data.message}`,
      );
    },
    onError: (error) => {
      toast.error(`Error creando llamada: ${error.message}`);
    },
  });

  /* Effects ---------------------------------------------------------------- */
  useEffect(() => {
    if (clients) {
      const newFiltered = clients.filter((c) =>
        selectedCompany ? String(c.company?.id) === selectedCompany : true,
      );
      setFilteredClients(newFiltered);
    }
  }, [clients, selectedCompany]);

  useEffect(() => {
    setReportTitle(title);
  }, [title]);

  const [reportType, setReportType] = useState(type);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReportType(type);
  }, [type]);

  const sentiment = describeSentiment(report?.sentiment);

  /* Handlers --------------------------------------------------------------- */
  const handleTitleSave = () => {
    setIsEditingTitle(false);
    onTitleChange(reportTitle);
  };

  const handleSave = () => {
    if (!selectedClient || !selectedCompany) {
      setError("Por favor selecciona una empresa y un cliente");
      return;
    }
    if (!consultant_id || consultant_id === -1) {
      setError(
        "Tu cuenta todavía no está activada: un administrador debe asignarte un rol de consultor para poder guardar llamadas.",
      );
      return;
    }

    setError(null);

    // Not `new Date(file.date)`: that reads a DD/MM/YYYY date as MM/DD.
    // parseCallDate accepts the API's ISO dates and the older DD/MM/YYYY
    // form, as local dates.
    const date = parseCallDate(file.date) ?? new Date();

    const payload = {
      name: reportTitle,
      // The model's 0-10 read on the customer. Falls back to the neutral
      // midpoint only if the API omitted the field.
      satisfaction: report.satisfaction ?? 5,
      duration: parseDurationToSeconds(file?.duration),
      summary: report.summary,
      date,
      main_ideas: report.keyTopics,
      type: reportType,
      consultant_id,
      client_id: Number(selectedClient),
      feedback: report.feedback,
      sentiment_analysis: report.sentiment,
      risk_words: report.riskWords,
      output: report.output,
      emotions: report.emotions,
      diarized_transcript: file.transcript,
    };

    createCall.mutate(payload);
  };

  /** What the downloads need to know about this call. */
  const exportedCall = () => ({
    title: reportTitle,
    date: file?.date ?? "",
    duration: file?.duration ?? "",
    type: reportType,
    report,
    transcript,
  });

  const handleDownloadMarkdown = () => {
    downloadMarkdown(exportedCall(), notes ?? []);
    toast.success("Markdown descargado");
  };

  const handleDownloadPDF = async () => {
    if (!contentRef.current) return;
    setIsDownloading(true);
    try {
      await downloadPdf(contentRef.current, exportedCall(), {
        key: activeTab,
        label: TAB_LABELS[activeTab],
      });
      toast.success("PDF descargado exitosamente");
    } catch (err) {
      console.error("Error generating PDF", err);
      toast.error("Error al generar el PDF. Por favor intenta de nuevo.");
    } finally {
      setIsDownloading(false);
    }
  };

  /* ---------------------------------------------------------------------- */
  /*                             JSX                                         */
  /* ---------------------------------------------------------------------- */

  return (
    <div className="flex-1 border border-t bg-gray-50 p-3 md:p-6">
      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm md:p-6">
        {/* ------------------------------------------------ Title + Pills -- */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center">
            {isEditingTitle ? (
              <>
                <input
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  className="border-b-2 border-primary text-2xl font-semibold text-gray-800 focus:outline-none"
                  autoFocus
                />
                <button
                  onClick={handleTitleSave}
                  aria-label="Guardar el nombre"
                  className="ml-2 rounded-full p-1 hover:bg-gray-100"
                >
                  <Check className="h-5 w-5 text-primary" />
                </button>
              </>
            ) : (
              <>
                <h1 className="text-2xl font-semibold text-gray-800">
                  {reportTitle}
                </h1>
                {/* A filed call keeps the name it was filed under. */}
                {callId === null && (
                  <button
                    onClick={() => setIsEditingTitle(true)}
                    aria-label="Cambiar el nombre"
                    className="ml-2 rounded-full p-1 hover:bg-gray-100"
                  >
                    <Edit2 className="h-4 w-4 text-gray-400" />
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-800">
              {reportType}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${sentiment.badge}`}
            >
              {sentiment.label}
            </span>
          </div>
        </div>

        {/* ------------------------------------------------ Form + Actions -- */}
        <div className="flex flex-col gap-4 md:flex-row md:justify-between">
          <div>
            {callId !== null ? (
              <p className="flex items-center gap-2 pb-6 pt-3 text-sm text-green-800">
                <CheckCircle2 className="h-4 w-4" />
                Guardada en el historial
              </p>
            ) : (
              <>
                {error && <p className="mb-2 text-sm text-red-500">{error}</p>}

                {/* ----------------------------- Company ------------------------ */}
                <div className="flex items-center gap-3 pb-4 pt-3">
                  <span className="w-20">Empresa:</span>
                  {companies ? (
                    <select
                      value={selectedCompany}
                      onChange={(e) => {
                        setSelectedCompany(e.target.value);
                        // The client belonged to the company just left.
                        setSelectedClient("");
                      }}
                      className="rounded border px-2 py-1"
                    >
                      <option value="">Seleccionar empresa</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="rounded border px-2 py-1">
                      Aún no hay empresas
                    </div>
                  )}
                </div>

                {/* ----------------------------- Client ------------------------- */}
                <div className="flex items-center gap-3 pb-6">
                  <span className="w-20">Cliente:</span>
                  {filteredClients ? (
                    <select
                      value={selectedClient}
                      onChange={(e) => setSelectedClient(e.target.value)}
                      className="rounded border px-2 py-1"
                    >
                      <option value="">Seleccionar cliente</option>
                      {filteredClients.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.firstname} {cl.lastname}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="rounded border px-2 py-1">
                      Aún no hay clientes
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ----------------------------- Buttons ----------------------- */}
            <div className="mb-6 flex flex-wrap items-center gap-3 md:mb-10">
              {/* Saving always inserts a new row, so the button is disabled
                  while a save is in flight and gone once the call is filed:
                  one analysis is one call in the metrics. */}
              {callId === null && (
                <button
                  onClick={handleSave}
                  disabled={createCall.isPending}
                  className="rounded-md bg-primary px-4 py-2 text-sm text-white hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {createCall.isPending ? "Guardando…" : "Guardar Llamada"}
                </button>
              )}

              <button
                onClick={handleDownloadPDF}
                disabled={isDownloading}
                title={`Descargar ${TAB_LABELS[activeTab]} como PDF`}
                className={`flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-medium text-white transition-all ${
                  isDownloading
                    ? "cursor-not-allowed opacity-50"
                    : "hover:bg-purple-700 hover:shadow-md active:scale-95"
                } `}
              >
                <Download size={14} />
                {isDownloading ? "Generando…" : "PDF"}
              </button>

              <button
                onClick={handleDownloadMarkdown}
                title="Descargar la llamada completa como Markdown"
                className="flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-sm font-medium text-purple-700 transition-all hover:bg-purple-50 hover:shadow-sm active:scale-95"
              >
                <FileDown size={14} />
                Markdown
              </button>
            </div>
          </div>

          {/* ----------------------------- Meta block ---------------------- */}
          <div className="flex flex-col">
            <div className="mt-2 text-sm text-gray-500">
              <div className="mb-1">
                Reporte de Llamada: {formatCallDate(file?.date)}
              </div>
              <div className="mb-1">Duración: {file?.duration ?? "—"}</div>
              {/*
                Two different metrics on two scales: rating is the model's 0-5
                read on the agent, satisfaction its 0-10 read on the customer.
                Satisfaction is the one saved and charted.
              */}
              <div className="mb-1">
                Calificación del agente:{" "}
                <span className="rounded-md bg-gray-200 px-2 py-0.5">
                  {formatScore(report?.rating, 5)}
                </span>
              </div>
              <div>
                Satisfacción del cliente:{" "}
                <span className="rounded-md bg-gray-200 px-2 py-0.5">
                  {formatScore(report?.satisfaction, 10)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {(file.scored_from_notes || (file.analysis_parts ?? 1) > 1) && (
          <p className="mb-4 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>
              Esta llamada no cabía completa en el modelo, así que
              {(file.analysis_parts ?? 1) > 1
                ? ` se leyó en ${file.analysis_parts} partes y se calificó con las notas de cada una. `
                : " se calificó con notas de la conversación, no con la transcripción completa. "}
              Lo que solo se nota al comparar momentos lejanos de la llamada
              puede faltar en el reporte.
            </span>
          </p>
        )}

        {/* ------------------------------------------------ Tabs ------------ */}
        <div className="mb-6 border-b border-gray-200">
          <div className="flex space-x-6 overflow-x-auto">
            <button
              onClick={() => setActiveTab("report")}
              className={`relative px-1 py-3 text-sm font-medium ${
                activeTab === "report"
                  ? "border-b-2 border-primary text-primary"
                  : "text-gray-500 hover:text-gray-700"
              } `}
            >
              Reporte de la llamada
            </button>
            <button
              onClick={() => setActiveTab("transcript")}
              className={`relative px-1 py-3 text-sm font-medium ${
                activeTab === "transcript"
                  ? "border-b-2 border-primary text-primary"
                  : "text-gray-500 hover:text-gray-700"
              } `}
            >
              Transcripción completa
            </button>
            <button
              onClick={() => setActiveTab("notes")}
              className={`relative inline-flex items-center gap-1.5 px-1 py-3 text-sm font-medium ${
                activeTab === "notes"
                  ? "border-b-2 border-primary text-primary"
                  : "text-gray-500 hover:text-gray-700"
              } `}
            >
              <StickyNote size={14} />
              Notas
            </button>
          </div>
        </div>

        {/* ------------------------------------------------ Main Content ---- */}
        <div ref={contentRef}>
          {activeTab === "report" ? (
            <div className="space-y-4">
              <ReportSection
                title="Retroalimentación"
                icon={<MessageSquare className="h-5 w-5 text-primary" />}
                content={report.feedback}
              />
              <ReportSection
                title="Temas Clave"
                icon={<ListChecks className="h-5 w-5 text-primary" />}
                listItems={report.keyTopics}
              />
              <ReportSection
                title="Emociones"
                icon={<SmilePlus className="h-5 w-5 text-primary" />}
                listItems={report.emotions}
              />
              <ReportSection
                title="Sentimiento de la llamada"
                icon={<HeartPulse className="h-5 w-5 text-primary" />}
                content={sentiment.label}
              />
              <ReportSection
                title="Resultado"
                icon={<ArrowRightLeft className="h-5 w-5 text-primary" />}
                content={report.output}
              />
              <ReportSection
                title="Palabras de Riesgo"
                icon={<AlertTriangle className="h-5 w-5 text-primary" />}
                listItems={report.riskWords}
              />
              <ReportSection
                title="Resumen"
                icon={<FileText className="h-5 w-5 text-primary" />}
                content={report.summary}
              />
            </div>
          ) : activeTab === "transcript" ? (
            <TranscriptSection
              transcript={transcript}
              highlightSeconds={highlightSeconds}
              // Pinning is only offered where the note can actually be
              // stored; an unsaved analysis has no row to attach it to.
              onAddNote={
                callId === null
                  ? undefined
                  : (seconds) => {
                      setDraftAnchor(seconds);
                      setActiveTab("notes");
                    }
              }
            />
          ) : (
            <NotesPanel
              callId={callId}
              draftAnchor={draftAnchor}
              onDraftAnchorChange={setDraftAnchor}
              onJumpTo={(seconds) => {
                setHighlightSeconds(seconds);
                setActiveTab("transcript");
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
