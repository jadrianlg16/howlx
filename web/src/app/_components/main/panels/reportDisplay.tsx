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
import { ReportSection } from "../reportSection";
import TranscriptSection from "../transcriptSection";
import { NotesPanel } from "../notesPanel";
import { callToMarkdown, markdownFilename } from "@/app/utils/reportMarkdown";
import { api } from "@/trpc/react";
import toast from "react-hot-toast";

interface Props {
  report: Report;
  file: FileData;
  transcript: TranscriptEntry[];
  title: string;
  onTitleChange: (newTitle: string) => void;
  type: string;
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
   * which case `justSavedCallId` carries the new id so the reviewer can
   * annotate what they just filed without reopening it.
   */
  const [justSavedCallId, setJustSavedCallId] = useState<number | null>(null);
  const [draftAnchor, setDraftAnchor] = useState<number | null>(null);
  const [highlightSeconds, setHighlightSeconds] = useState<number | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [reportTitle, setReportTitle] = useState(title);
  const [isDownloading, setIsDownloading] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const [selectedClient, setSelectedClient] = useState<string>("");
  const [selectedCompany, setSelectedCompany] = useState<string>("");

  const savedCallId = file.id.startsWith("saved-")
    ? Number(file.id.slice("saved-".length))
    : justSavedCallId;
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
      setJustSavedCallId(callResult.id);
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
        selectedCompany ? c.company?.name === selectedCompany : true,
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

  /* Helpers ---------------------------------------------------------------- */
  const getClientId = () => {
    if (!clients) return -1;
    const target = clients.find(
      (c) => `${c.firstname} ${c.lastname}` === selectedClient,
    );
    return target ? target.id : -1;
  };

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

    const clientId = getClientId();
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
      client_id: clientId,
      feedback: report.feedback,
      sentiment_analysis: report.sentiment,
      risk_words: report.riskWords,
      output: report.output,
      emotions: report.emotions,
      diarized_transcript: file.transcript,
    };

    createCall.mutate(payload);
  };

  /**
   * Download the whole call as Markdown.
   *
   * Everything the screen knows, in a format something else can read — which
   * the PDF, being a rasterised picture of the DOM, never was. It also carries
   * the two things that export could not reach: the transcript's timings and
   * the reviewer's notes.
   */
  const handleDownloadMarkdown = () => {
    const text = callToMarkdown({
      title: reportTitle,
      date: file?.date ?? "",
      duration: file?.duration ?? "",
      type: reportType,
      report,
      transcript,
      notes: notes ?? [],
    });

    const url = URL.createObjectURL(
      new Blob([text], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = markdownFilename(reportTitle);
    link.click();
    // Revoking immediately can race the download in some browsers; a tick is
    // enough and the object is small.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Markdown descargado");
  };

  const handleDownloadPDF = async () => {
    if (!contentRef.current) return;
    setIsDownloading(true);
    try {
      const html2pdf = (await import("html2pdf.js")).default;
      const element = contentRef.current;

      /* clone so we can strip form controls -------------------------------- */
      const cloned = element.cloneNode(true) as HTMLElement;
      cloned
        .querySelectorAll("button, select, input")
        .forEach((n) => n.remove());

      /* add header --------------------------------------------------------- */
      // Built with textContent, never innerHTML: the title and the sentiment
      // come from the model and the user, and html2pdf renders this subtree
      // in the live document, where markup in them would run.
      const line = (tag: string, style: string, text: string) => {
        const node = document.createElement(tag);
        node.setAttribute("style", style);
        node.textContent = text;
        return node;
      };
      const header = document.createElement("div");
      header.append(
        line(
          "h1",
          "font-size:24px;font-weight:bold;margin-bottom:8px;color:#111827;",
          reportTitle,
        ),
        line(
          "p",
          "font-size:14px;color:#6b7280;margin-bottom:12px;",
          `${TAB_LABELS[activeTab]} – Generado el ${new Date().toLocaleDateString("es-MX")}`,
        ),
      );
      const meta = document.createElement("div");
      meta.setAttribute(
        "style",
        "font-size:12px;color:#6b7280;margin-bottom:24px;",
      );
      meta.append(
        line("div", "", `Fecha de llamada: ${formatCallDate(file?.date)}`),
        line("div", "", `Duración: ${file?.duration ?? "—"}`),
        line("div", "", `Tipo: ${reportType}`),
        line("div", "", `Sentimiento: ${report?.sentiment ?? "—"}`),
      );
      header.append(
        meta,
        line(
          "hr",
          "margin-bottom:24px;border:0;border-top:1px solid #e5e7eb;",
          "",
        ),
      );
      cloned.insertBefore(header, cloned.firstChild);

      /* generate ----------------------------------------------------------- */
      const opt = {
        margin: 0.75,
        filename: `${reportTitle.replace(/[^a-z0-9]/gi, "_")}_${activeTab}_${
          new Date().toISOString().split("T")[0]
        }.pdf`,
        image: { type: "jpeg" as const, quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          letterRendering: true,
          scrollY: -window.scrollY,
        },
        jsPDF: {
          unit: "in",
          format: "letter",
          orientation: "portrait" as const,
          compress: true,
        },
        pagebreak: { mode: ["avoid-all", "css", "legacy"] },
      };

      await html2pdf().set(opt).from(cloned).save();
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
                <button
                  onClick={() => setIsEditingTitle(true)}
                  className="ml-2 rounded-full p-1 hover:bg-gray-100"
                >
                  <Edit2 className="h-4 w-4 text-gray-400" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-800">
              {reportType}
            </span>
            <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-800">
              {report?.sentiment ?? "—"}
            </span>
          </div>
        </div>

        {/* ------------------------------------------------ Form + Actions -- */}
        <div className="flex flex-col gap-4 md:flex-row md:justify-between">
          <div>
            {error && <p className="mb-2 text-sm text-red-500">{error}</p>}

            {/* ----------------------------- Company ------------------------ */}
            <div className="flex items-center gap-3 pb-4 pt-3">
              <span className="w-20">Empresa:</span>
              {companies ? (
                <select
                  value={selectedCompany}
                  onChange={(e) => setSelectedCompany(e.target.value)}
                  className="rounded border px-2 py-1"
                >
                  <option value="">Seleccionar empresa</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.name}>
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
                    <option
                      key={cl.id}
                      value={`${cl.firstname} ${cl.lastname}`}
                    >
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

            {/* ----------------------------- Buttons ----------------------- */}
            <div className="mb-6 flex flex-wrap items-center gap-3 md:mb-10">
              {/* Saving always inserts a new row, so the button is disabled
                  while a save is in flight: a double click files one call. */}
              <button
                onClick={handleSave}
                disabled={createCall.isPending}
                className="rounded-md bg-primary px-4 py-2 text-sm text-white hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {createCall.isPending ? "Guardando…" : "Guardar Llamada"}
              </button>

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
                  {report?.rating ?? "—"}/5
                </span>
              </div>
              <div>
                Satisfacción del cliente:{" "}
                <span className="rounded-md bg-gray-200 px-2 py-0.5">
                  {report?.satisfaction ?? "—"}/10
                </span>
              </div>
            </div>
          </div>
        </div>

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
                content={report.sentiment}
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
