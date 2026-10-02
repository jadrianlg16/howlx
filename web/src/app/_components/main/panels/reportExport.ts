import { formatCallDate } from "@/app/utils/dates";
import {
  callToMarkdown,
  markdownFilename,
  type NoteForExport,
} from "@/app/utils/reportMarkdown";
import type { Report, TranscriptEntry } from "@/app/utils/types/main";

/**
 * The two downloads the report offers: the whole call as Markdown, and the
 * tab on screen as a PDF.
 */

export interface ExportedCall {
  title: string;
  date: string;
  duration: string;
  type: string;
  report: Report;
  transcript: TranscriptEntry[];
}

/** Hand the browser *blob* as a download called *filename*. */
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Revoking immediately can race the download in some browsers; a tick is
  // enough and the object is small.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The whole call as Markdown.
 *
 * Everything the screen knows, in a format something else can read — which
 * the PDF, being a rasterised picture of the DOM, never was. It also carries
 * the two things that export could not reach: the transcript's timings and
 * the reviewer's notes.
 */
export function downloadMarkdown(call: ExportedCall, notes: NoteForExport[]) {
  const text = callToMarkdown({ ...call, notes });
  download(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
    markdownFilename(call.title),
  );
}

/**
 * The tab on screen as a PDF: a copy of *element* without its form controls,
 * under a header with the title and the call's details.
 */
export async function downloadPdf(
  element: HTMLElement,
  call: ExportedCall,
  tab: { key: string; label: string },
) {
  const html2pdf = (await import("html2pdf.js")).default;

  const cloned = element.cloneNode(true) as HTMLElement;
  cloned.querySelectorAll("button, select, input").forEach((n) => n.remove());

  // Built with textContent, never innerHTML: the title and the sentiment
  // come from the model and the user, and html2pdf renders this subtree in
  // the live document, where markup in them would run.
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
      call.title,
    ),
    line(
      "p",
      "font-size:14px;color:#6b7280;margin-bottom:12px;",
      `${tab.label} – Generado el ${new Date().toLocaleDateString("es-MX")}`,
    ),
  );
  const meta = document.createElement("div");
  meta.setAttribute(
    "style",
    "font-size:12px;color:#6b7280;margin-bottom:24px;",
  );
  meta.append(
    line("div", "", `Fecha de llamada: ${formatCallDate(call.date)}`),
    line("div", "", `Duración: ${call.duration || "—"}`),
    line("div", "", `Tipo: ${call.type}`),
    line("div", "", `Sentimiento: ${call.report?.sentiment ?? "—"}`),
  );
  header.append(
    meta,
    line("hr", "margin-bottom:24px;border:0;border-top:1px solid #e5e7eb;", ""),
  );
  cloned.insertBefore(header, cloned.firstChild);

  // A variable rather than an inline literal: html2pdf's typings omit
  // jsPDF's `compress`, which it passes through.
  const options = {
    margin: 0.75,
    filename: `${call.title.replace(/[^a-z0-9]/gi, "_")}_${tab.key}_${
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

  await html2pdf().set(options).from(cloned).save();
}
