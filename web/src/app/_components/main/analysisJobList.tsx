import React from "react";
import { AlertTriangle, Download, RotateCcw, X } from "lucide-react";

import { AnalysisProgress } from "./analysisProgress";
import type { AnalysisJob } from "./analysisStore";

interface Props {
  jobs: AnalysisJob[];
  onRetry: (key: string) => void;
  onDismiss: (key: string) => void;
}

/** Hand the recording back: one made in the browser exists nowhere else. */
function saveRecording(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const ACTION_CLASS =
  "inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-100";

/**
 * Analyses that are running with their dialog closed, and the ones that
 * failed. A failure stays here until someone deals with it, with the recording
 * still attached, instead of passing by in a toast.
 */
export const AnalysisJobList: React.FC<Props> = ({
  jobs,
  onRetry,
  onDismiss,
}) => {
  if (jobs.length === 0) return null;

  return (
    <ul
      aria-label="Análisis en curso"
      className="space-y-3 bg-gray-50 p-3 md:px-6 md:pt-6"
    >
      {jobs.map((job) =>
        job.error === null ? (
          <li
            key={job.key}
            className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
          >
            <p className="mb-2 break-words text-sm text-gray-600">{job.name}</p>
            <AnalysisProgress stage={job.stage} />
          </li>
        ) : (
          <li
            key={job.key}
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">
                  No se pudo analizar «{job.name}»
                </p>
                <p className="mt-1 break-words text-sm">{job.error}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(job.resumable || job.file) && (
                    <button
                      type="button"
                      onClick={() => onRetry(job.key)}
                      className={ACTION_CLASS}
                    >
                      <RotateCcw size={14} />
                      Reintentar
                    </button>
                  )}
                  {job.file && (
                    <button
                      type="button"
                      onClick={() => saveRecording(job.file!)}
                      className={ACTION_CLASS}
                    >
                      <Download size={14} />
                      Descargar grabación
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Descartar ${job.name}`}
                onClick={() => onDismiss(job.key)}
                className="rounded p-1 hover:bg-red-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </li>
        ),
      )}
    </ul>
  );
};
