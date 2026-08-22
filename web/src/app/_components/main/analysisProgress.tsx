import React from 'react';

/**
 * What the analysis is doing right now.
 *
 * An upload takes minutes and used to show an indeterminate bar pinned at
 * 100% with the word "Procesando…" under it — the same picture whether the
 * model was working, rate-limited or dead. On a phone, which is the primary
 * device here, two silent minutes reads as a crash and the user kills the app.
 *
 * The stage names are the wire values from `GET /upload/status/{id}`; keeping
 * the mapping here means the API says what happened and the UI decides how to
 * say it.
 */
export const ANALYSIS_STAGES = [
  'receiving',
  'extracting_audio',
  'transcribing',
  'identifying_speakers',
  'generating_report',
] as const;

export type AnalysisStage = (typeof ANALYSIS_STAGES)[number];

const STAGE_COPY: Record<AnalysisStage, string> = {
  receiving: 'Recibiendo la grabación…',
  extracting_audio: 'Extrayendo el audio…',
  transcribing: 'Transcribiendo la llamada…',
  identifying_speakers: 'Identificando a los participantes…',
  generating_report: 'Generando el reporte…',
};

/** The one that genuinely takes minutes, so it is worth saying so. */
const SLOW_STAGES: ReadonlySet<string> = new Set(['transcribing']);

interface Props {
  stage: string | null;
}

export const AnalysisProgress: React.FC<Props> = ({ stage }) => {
  const index = ANALYSIS_STAGES.indexOf(stage as AnalysisStage);
  const known = index >= 0;

  // Never 0% and never 100%: a bar at either end reads as "nothing is
  // happening" or "it is finished and stuck".
  const percent = known
    ? Math.round(((index + 1) / (ANALYSIS_STAGES.length + 1)) * 100)
    : 8;

  return (
    <div>
      <p className="text-gray-800 font-medium mb-2">
        {known ? STAGE_COPY[stage as AnalysisStage] : 'Preparando el análisis…'}
      </p>

      <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
        <div
          className="bg-purple-500 h-2.5 rounded-full transition-all duration-500 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="flex justify-between items-baseline mt-2">
        <p className="text-xs text-gray-500">
          {known ? `Paso ${index + 1} de ${ANALYSIS_STAGES.length}` : ''}
        </p>
        {stage && SLOW_STAGES.has(stage) && (
          <p className="text-xs text-gray-400">Puede tardar varios minutos</p>
        )}
      </div>

      <p className="text-xs text-gray-400 mt-3">
        Puedes dejar esta pantalla abierta; el análisis continúa en el servidor.
      </p>
    </div>
  );
};

export default AnalysisProgress;
