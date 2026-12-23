import type { Report, TranscriptEntry } from "@/app/utils/types/main";
import { formatCallDate, formatDurationFromSeconds } from "@/app/utils/dates";
import { describeSentiment } from "@/app/utils/sentiment";

/**
 * Render a call into a Markdown document.
 *
 * The only export was a PDF built by rasterising the DOM with html2canvas —
 * a picture of the screen, with the screen's colours, its truncation and its
 * form controls stripped out by hand. Nothing downstream can read it: not a
 * search index, not a ticket, not a model, not the person who wants to paste
 * two paragraphs into an email.
 *
 * Markdown is the opposite trade. It loses the styling and keeps everything
 * else, including the parts the PDF never had — the transcript timings and the
 * reviewer's notes, which live in a tab the PDF export cannot reach.
 *
 * Pure, so it can be tested without a DOM and reused by anything that needs
 * the same document.
 */

export interface NoteForExport {
  body: string;
  author: string;
  anchorSeconds: number | null;
  createdAt: string;
}

export interface CallForExport {
  title: string;
  date: string;
  duration: string;
  type: string;
  report: Report;
  transcript: TranscriptEntry[];
  notes: NoteForExport[];
}

/** A bullet list, or an explicit em dash — an empty section reads as a bug. */
const list = (items: string[] | undefined): string =>
  items?.length ? items.map((item) => `- ${item}`).join("\n") : "—";

/** `4/5`, or a bare dash when the score is not known. */
export const formatScore = (
  score: number | null | undefined,
  outOf: number,
): string => (score == null ? "—" : `${score}/${outOf}`);

const section = (heading: string, body: string): string =>
  `## ${heading}\n\n${body.trim() || "—"}\n`;

export function callToMarkdown(call: CallForExport): string {
  const { report } = call;

  const parts: string[] = [
    `# ${call.title || "Llamada sin nombre"}`,
    "",
    `| | |`,
    `|---|---|`,
    `| Fecha | ${formatCallDate(call.date)} |`,
    `| Duración | ${call.duration || "—"} |`,
    `| Tipo | ${call.type || "—"} |`,
    `| Sentimiento | ${describeSentiment(report.sentiment).label} |`,
    `| Calificación del agente | ${formatScore(report.rating, 5)} |`,
    `| Satisfacción del cliente | ${formatScore(report.satisfaction, 10)} |`,
    "",
    section("Resumen", report.summary),
    section("Retroalimentación", report.feedback),
    section("Temas clave", list(report.keyTopics)),
    section("Emociones", list(report.emotions)),
    section("Resultado", report.output),
    section("Palabras de riesgo", list(report.riskWords)),
  ];

  if (call.notes.length) {
    const notes = call.notes.map((note) => {
      const stamp =
        note.anchorSeconds === null
          ? ""
          : `**[${formatDurationFromSeconds(note.anchorSeconds)}]** `;
      // The body is quoted so a note containing its own headings cannot
      // restructure the document around it.
      const quoted = note.body
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      return `${stamp}*${note.author}* — ${new Date(note.createdAt).toLocaleString("es-MX")}\n\n${quoted}`;
    });
    parts.push(section("Notas", notes.join("\n\n")));
  }

  if (call.transcript.length) {
    const lines = call.transcript.map((entry) => {
      const stamp =
        typeof entry.start === "number"
          ? `**[${formatDurationFromSeconds(entry.start)}] `
          : "**";
      return `${stamp}${entry.speaker}:** ${entry.text}`;
    });
    parts.push(section("Transcripción", lines.join("\n\n")));
  }

  return parts.join("\n");
}

/** A filesystem-safe stem for the download, derived from the call's title. */
export function markdownFilename(title: string): string {
  const stem = (title || "llamada")
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "");
  const today = new Date().toISOString().slice(0, 10);
  return `${stem || "llamada"}_${today}.md`;
}
