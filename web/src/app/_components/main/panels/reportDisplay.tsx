// reportDisplay.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';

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
  FileDown
} from 'lucide-react';
import type { Report, TranscriptEntry, FileData } from '@/app/utils/types/main';
import {
  formatCallDate,
  parseCallDate,
  parseDurationToSeconds,
} from '@/app/utils/dates';
import { ReportSection } from '../reportSection';
import TranscriptSection from '../transcriptSection';
import { NotesPanel } from '../notesPanel';
import { callToMarkdown, markdownFilename } from '@/app/utils/reportMarkdown';
import { api } from '@/trpc/react';
import toast from 'react-hot-toast';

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
  report: 'Reporte de Llamada',
  transcript: 'Transcripción Completa',
  notes: 'Notas',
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
  type
}) => {
  const [activeTab, setActiveTab] = useState<'report' | 'transcript' | 'notes'>('report');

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

  const [selectedClient, setSelectedClient] = useState<string>('');
  const [selectedCompany, setSelectedCompany] = useState<string>('');

  const savedCallId = file.id.startsWith('saved-')
    ? Number(file.id.slice('saved-'.length))
    : justSavedCallId;
  const callId = Number.isFinite(savedCallId) && savedCallId ? savedCallId : null;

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
        `Llamada ${callResult.name || 'sin nombre'} ${data.message}`
      );
    },
    onError: (error) => {
      toast.error(`Error creando llamada: ${error.message}`);
    }
  });

  /* Effects ---------------------------------------------------------------- */
  useEffect(() => {
    if (clients) {
      const newFiltered = clients.filter((c) =>
        selectedCompany ? c.company?.name === selectedCompany : true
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
      (c) => `${c.firstname} ${c.lastname}` === selectedClient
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
      setError('Por favor selecciona una empresa y un cliente');
      return;
    }
    if (!consultant_id || consultant_id === -1) {
      setError('Tu cuenta todavía no está activada: un administrador debe asignarte un rol de consultor para poder guardar llamadas.');
      return;
    }

    setError(null);

    const clientId = getClientId();
    // `new Date(file.date)` read the API's old DD/MM/YYYY through the US
    // MM/DD heuristic: days 1-12 filed the call under a transposed month and
    // days 13-31 were Invalid Date and silently became "now". parseCallDate
    // reads both the current ISO shape and the legacy one, as a local date.
    const date = parseCallDate(file.date) ?? new Date();

    const payload = {
      name: reportTitle,
      // The model's 0-10 read on the customer, not a constant. This was
      // hardcoded to 10, so every saved call scored a perfect 10 and the
      // satisfaction dashboards were plotting a flat line. Falls back to the
      // neutral midpoint only if the API omitted the field.
      satisfaction: report.satisfaction ?? 5,
      duration: parseDurationToSeconds(file?.duration), // FIX: accepts undefined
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
      diarized_transcript: file.transcript
    };

    /* Debug -------------------------------------------------------------- */
    // console.log('➜ payload.duration', payload.duration);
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
      date: file?.date ?? '',
      duration: file?.duration ?? '',
      type: reportType,
      report,
      transcript,
      notes: notes ?? [],
    });

    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = markdownFilename(reportTitle);
    link.click();
    // Revoking immediately can race the download in some browsers; a tick is
    // enough and the object is small.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success('Markdown descargado');
  };

  const handleDownloadPDF = async () => {
    if (!contentRef.current) return;
    setIsDownloading(true);
    try {
      const html2pdf = (await import('html2pdf.js')).default;
      const element = contentRef.current;

      /* clone so we can strip form controls -------------------------------- */
      const cloned = element.cloneNode(true) as HTMLElement;
      cloned.querySelectorAll('button, select, input').forEach((n) => n.remove());

      /* add header --------------------------------------------------------- */
      const header = document.createElement('div');
      header.innerHTML = `
        <h1 style="font-size:24px;font-weight:bold;margin-bottom:8px;color:#111827;">
          ${reportTitle}
        </h1>
        <p style="font-size:14px;color:#6b7280;margin-bottom:12px;">
          ${TAB_LABELS[activeTab]}
          &nbsp;–&nbsp;Generado el ${new Date().toLocaleDateString('es-MX')}
        </p>
        <div style="font-size:12px;color:#6b7280;margin-bottom:24px;">
          <div>Fecha de llamada: ${formatCallDate(file?.date)}</div>
          <div>Duración: ${file?.duration ?? '—'}</div>
          <div>Tipo: ${reportType}</div>
          <div>Sentimiento: ${report?.sentiment ?? '—'}</div>
        </div>
        <hr style="margin-bottom:24px;border:0;border-top:1px solid #e5e7eb;">
      `;
      cloned.insertBefore(header, cloned.firstChild);

      /* generate ----------------------------------------------------------- */
      const opt = {
        margin: 0.75,
        filename: `${reportTitle.replace(/[^a-z0-9]/gi, '_')}_${activeTab}_${new Date()
          .toISOString()
          .split('T')[0]}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          letterRendering: true,
          scrollY: -window.scrollY
        },
        jsPDF: {
          unit: 'in',
          format: 'letter',
          orientation: 'portrait',
          compress: true
        },
        pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
      };

      await html2pdf().set(opt).from(cloned).save();
      toast.success('PDF descargado exitosamente');
    } catch (err) {
      console.error('Error generating PDF', err);
      toast.error('Error al generar el PDF. Por favor intenta de nuevo.');
    } finally {
      setIsDownloading(false);
    }
  };

  /* ---------------------------------------------------------------------- */
  /*                             JSX                                         */
  /* ---------------------------------------------------------------------- */

  return (
    <div className="flex-1 p-3 md:p-6 bg-gray-50 border border-t">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 md:p-6">
        {/* ------------------------------------------------ Title + Pills -- */}
        <div className="flex flex-wrap gap-2 justify-between items-start mb-4">
          <div className="flex items-center">
            {isEditingTitle ? (
              <>
                <input
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  className="text-2xl font-semibold text-gray-800 border-b-2 border-primary focus:outline-none"
                  autoFocus
                />
                <button
                  onClick={handleTitleSave}
                  className="ml-2 p-1 rounded-full hover:bg-gray-100"
                >
                  <Check className="w-5 h-5 text-primary" />
                </button>
              </>
            ) : (
              <>
                <h1 className="text-2xl font-semibold text-gray-800">
                  {reportTitle}
                </h1>
                <button
                  onClick={() => setIsEditingTitle(true)}
                  className="ml-2 p-1 rounded-full hover:bg-gray-100"
                >
                  <Edit2 className="w-4 h-4 text-gray-400" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <span className="bg-blue-100 text-blue-800 font-medium text-xs px-3 py-1 rounded-full">
              {reportType}
            </span>
            <span className="bg-green-100 text-green-800 font-medium text-xs px-3 py-1 rounded-full">
              {report?.sentiment ?? '—'}
            </span>
          </div>
        </div>

        {/* ------------------------------------------------ Form + Actions -- */}
        <div className="flex flex-col gap-4 md:flex-row md:justify-between">
          <div>
            {error && <p className="text-red-500 text-sm mb-2">{error}</p>}

            {/* ----------------------------- Empresa ------------------------ */}
            <div className="flex items-center gap-3 pb-4 pt-3">
              <span className="w-20">Empresa:</span>
              {companies ? (
                <select
                  value={selectedCompany}
                  onChange={(e) => setSelectedCompany(e.target.value)}
                  className="border rounded px-2 py-1"
                >
                  <option value="">Seleccionar empresa</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="border rounded px-2 py-1">Aún no hay empresas</div>
              )}
            </div>

            {/* ----------------------------- Cliente ------------------------ */}
            <div className="flex items-center gap-3 pb-6">
              <span className="w-20">Cliente:</span>
              {filteredClients ? (
                <select
                  value={selectedClient}
                  onChange={(e) => setSelectedClient(e.target.value)}
                  className="border rounded px-2 py-1"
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
                <div className="border rounded px-2 py-1">Aún no hay clientes</div>
              )}
            </div>

            {/* ----------------------------- Buttons ----------------------- */}
            <div className="flex flex-wrap items-center gap-3 mb-6 md:mb-10">
              {/* Saving now always inserts, so the button has to stop a
                  double click from filing the same call twice. */}
              <button
                onClick={handleSave}
                disabled={createCall.isPending}
                className="py-2 px-4 bg-primary text-white rounded-md hover:bg-purple-600 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {createCall.isPending ? 'Guardando…' : 'Guardar Llamada'}
              </button>

              <button
                onClick={handleDownloadPDF}
                disabled={isDownloading}
                title={`Descargar ${TAB_LABELS[activeTab]} como PDF`}
                className={`
                  flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium
                  bg-purple-600 text-white rounded-lg transition-all
                  ${
                    isDownloading
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:bg-purple-700 hover:shadow-md active:scale-95'
                  }
                `}
              >
                <Download size={14} />
                {isDownloading ? 'Generando…' : 'PDF'}
              </button>

              <button
                onClick={handleDownloadMarkdown}
                title="Descargar la llamada completa como Markdown"
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-white text-purple-700 border border-purple-200 rounded-lg transition-all hover:bg-purple-50 hover:shadow-sm active:scale-95"
              >
                <FileDown size={14} />
                Markdown
              </button>
            </div>
          </div>

          {/* ----------------------------- Meta block ---------------------- */}
          <div className="flex flex-col">
            <div className="mt-2 text-sm text-gray-500">
              <div className="mb-1">Reporte de Llamada: {formatCallDate(file?.date)}</div>
              <div className="mb-1">Duración: {file?.duration ?? '—'}</div>
              {/*
                This block showed `report.rating` under the heading
                "Calificación de Satisfacción". They are two different metrics
                on two different scales: rating is the model's 0-5 read on the
                AGENT, satisfaction its 0-10 read on the CUSTOMER — and it is
                satisfaction, not rating, that is saved and charted. Showing
                one labelled as the other meant the screen could read 5 while
                the dashboards plotted 9.
              */}
              <div className="mb-1">
                Calificación del agente:{' '}
                <span className="bg-gray-200 px-2 py-0.5 rounded-md">
                  {report?.rating ?? '—'}/5
                </span>
              </div>
              <div>
                Satisfacción del cliente:{' '}
                <span className="bg-gray-200 px-2 py-0.5 rounded-md">
                  {report?.satisfaction ?? '—'}/10
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------ Tabs ------------ */}
        <div className="border-b border-gray-200 mb-6">
          <div className="flex space-x-6 overflow-x-auto">
            <button
              onClick={() => setActiveTab('report')}
              className={`
                py-3 px-1 text-sm font-medium relative
                ${
                  activeTab === 'report'
                    ? 'text-primary border-b-2 border-primary'
                    : 'text-gray-500 hover:text-gray-700'
                }
              `}
            >
              Report
            </button>
            <button
              onClick={() => setActiveTab('transcript')}
              className={`
                py-3 px-1 text-sm font-medium relative
                ${
                  activeTab === 'transcript'
                    ? 'text-primary border-b-2 border-primary'
                    : 'text-gray-500 hover:text-gray-700'
                }
              `}
            >
              Full Transcript
            </button>
            <button
              onClick={() => setActiveTab('notes')}
              className={`
                py-3 px-1 text-sm font-medium relative inline-flex items-center gap-1.5
                ${
                  activeTab === 'notes'
                    ? 'text-primary border-b-2 border-primary'
                    : 'text-gray-500 hover:text-gray-700'
                }
              `}
            >
              <StickyNote size={14} />
              Notas
            </button>
          </div>
        </div>

        {/* ------------------------------------------------ Main Content ---- */}
        <div ref={contentRef}>
          {activeTab === 'report' ? (
            <div className="space-y-4">
              <ReportSection
                title="Retroalimentación"
                icon={<MessageSquare className="w-5 h-5 text-primary" />}
                content={report.feedback}
              />
              <ReportSection
                title="Temas Clave"
                icon={<ListChecks className="w-5 h-5 text-primary" />}
                listItems={report.keyTopics}
              />
              <ReportSection
                title="Emociones"
                icon={<SmilePlus className="w-5 h-5 text-primary" />}
                listItems={report.emotions}
              />
              <ReportSection
                title="Sentimiento de la llamada"
                icon={<HeartPulse className="w-5 h-5 text-primary" />}
                content={report.sentiment}
              />
              <ReportSection
                title="Resultado"
                icon={<ArrowRightLeft className="w-5 h-5 text-primary" />}
                content={report.output}
              />
              <ReportSection
                title="Palabras de Riesgo"
                icon={<AlertTriangle className="w-5 h-5 text-primary" />}
                listItems={report.riskWords}
              />
              <ReportSection
                title="Resumen"
                icon={<FileText className="w-5 h-5 text-primary" />}
                content={report.summary}
              />
            </div>
          ) : activeTab === 'transcript' ? (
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
                      setActiveTab('notes');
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
                setActiveTab('transcript');
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
