import type { FileData } from "@/app/utils/types/main";

/**
 * Starting an analysis and following it to the end.
 *
 * The analysis runs on the server and outlives the request that started it, so
 * the browser losing sight of it is not the analysis failing. This module
 * keeps those two apart: a dropped poll is retried, and only an answer from
 * the server (or a long silence) ends the wait. No React here, so the rules
 * can be tested on their own.
 */

export const POLL_INTERVAL_MS = 1500;

/**
 * How long the server may stay unreachable before the wait is given up. Longer
 * than a laptop changing networks or the web container restarting.
 */
export const MAX_SILENCE_MS = 2 * 60 * 1000;

/** An analysis the browser is waiting for, as remembered across a reload. */
export interface PendingAnalysis {
  requestId: string;
  name: string;
}

export type AnalysisFailure =
  /** The server says the analysis failed, or refused the file. */
  | "failed"
  /** The server no longer knows the id: it restarted, or the result expired. */
  | "lost"
  /** The session ended. The analysis is still running. */
  | "signed_out"
  /** Nothing answered for MAX_SILENCE_MS. The analysis may still be running. */
  | "unreachable";

export class AnalysisJobError extends Error {
  constructor(
    readonly kind: AnalysisFailure,
    message: string,
  ) {
    super(message);
    this.name = "AnalysisJobError";
  }

  /** Whether asking again later, with the same id, can still find the result. */
  get resumable(): boolean {
    return this.kind === "signed_out" || this.kind === "unreachable";
  }
}

const SIGNED_OUT =
  "Tu sesión terminó. El análisis sigue en el servidor: vuelve a iniciar sesión en esta pestaña para recuperarlo.";
const LOST =
  "El servidor ya no tiene este análisis: se reinició mientras corría o el resultado caducó. Hay que volver a analizar la llamada.";
const UNREACHABLE =
  "No hay respuesta del servidor. El análisis puede seguir corriendo: recarga la página cuando vuelva la conexión para retomarlo.";

async function readDetail(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as {
      detail?: unknown;
      error?: unknown;
    };
    for (const value of [body?.detail, body?.error]) {
      if (typeof value === "string" && value) return value;
    }
    return null;
  } catch {
    return null;
  }
}

/** YYYY-MM-DD in local time. */
function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Why the upload was refused, in the words of the interface. */
async function refusal(response: Response): Promise<string> {
  const detail = await readDetail(response);
  if (response.status === 413) {
    const limit = /\d+\s?MB/.exec(detail ?? "")?.[0];
    return limit
      ? `La grabación supera el tamaño máximo de ${limit}.`
      : "La grabación supera el tamaño máximo.";
  }
  if (response.status >= 502 && response.status <= 504) {
    return "El servicio de análisis no responde. Inténtalo de nuevo en unos minutos.";
  }
  return detail ?? `Error ${response.status} al subir la grabación`;
}

/** Upload the recording. Resolves with the id to follow. */
export async function startAnalysis(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);
  // The day it was recorded, on this person's calendar. The server only knows
  // its own clock, which is already on tomorrow for an evening call in Mexico.
  formData.append("recorded_on", localDay(new Date(file.lastModified)));

  let response: Response;
  try {
    response = await fetch("/api/analyze/start", {
      method: "POST",
      body: formData,
    });
  } catch {
    throw new AnalysisJobError(
      "failed",
      "No se pudo subir la grabación: se perdió la conexión con el servidor.",
    );
  }

  if (response.status === 401) {
    throw new AnalysisJobError(
      "failed",
      "Tu sesión terminó antes de subir la grabación. Vuelve a iniciar sesión.",
    );
  }
  if (!response.ok) {
    throw new AnalysisJobError("failed", await refusal(response));
  }

  const { request_id: requestId } = (await response.json()) as {
    request_id: string;
  };
  return requestId;
}

interface FollowOptions {
  onStage?: (stage: string | null) => void;
  /** Stops the wait without an error; the promise resolves with null. */
  signal?: AbortSignal;
  /** Replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Poll until the analysis ends.
 *
 * There is no overall deadline: every model call on the server has its own, so
 * while the server answers "processing" it is still working, and a long call on
 * a local model legitimately takes longer than any number picked here.
 */
export async function followAnalysis(
  requestId: string,
  {
    onStage,
    signal,
    sleep = realSleep,
    now = () => Date.now(),
  }: FollowOptions = {},
): Promise<FileData | null> {
  let lastAnswer = now();

  while (!signal?.aborted) {
    let response: Response | null = null;
    try {
      response = await fetch(`/api/analyze/status/${requestId}`, {
        cache: "no-store",
      });
    } catch {
      // Offline, or the connection dropped mid-poll.
    }
    if (signal?.aborted) return null;

    if (response?.status === 401) {
      throw new AnalysisJobError("signed_out", SIGNED_OUT);
    }
    if (response?.status === 404) {
      throw new AnalysisJobError("lost", LOST);
    }
    if (response && response.status >= 400 && response.status < 500) {
      throw new AnalysisJobError(
        "failed",
        (await readDetail(response)) ??
          `Error ${response.status} consultando el análisis`,
      );
    }

    if (response?.ok) {
      const status = (await response.json().catch(() => null)) as {
        status: string;
        stage: string | null;
        result: FileData | null;
        error: string | null;
      } | null;

      if (status) {
        lastAnswer = now();
        if (status.status === "failed") {
          throw new AnalysisJobError(
            "failed",
            status.error ?? "El análisis falló",
          );
        }
        if (status.status === "completed" && status.result) {
          return status.result;
        }
        onStage?.(status.stage);
      }
    }

    if (now() - lastAnswer > MAX_SILENCE_MS) {
      throw new AnalysisJobError("unreachable", UNREACHABLE);
    }
    await sleep(POLL_INTERVAL_MS);
  }

  return null;
}

/* ---------- Remembering what is running, so a reload can pick it up ------- */

const PENDING_KEY = "howlx-pending-analyses";

export function readPending(): PendingAnalysis[] {
  try {
    const parsed: unknown = JSON.parse(
      sessionStorage.getItem(PENDING_KEY) ?? "[]",
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is PendingAnalysis =>
        typeof (entry as PendingAnalysis | null)?.requestId === "string" &&
        typeof (entry as PendingAnalysis | null)?.name === "string",
    );
  } catch {
    return [];
  }
}

function writePending(entries: PendingAnalysis[]) {
  try {
    if (entries.length === 0) sessionStorage.removeItem(PENDING_KEY);
    else sessionStorage.setItem(PENDING_KEY, JSON.stringify(entries));
  } catch {
    // Storage full or blocked: the analysis still runs, it just cannot be
    // picked up after a reload.
  }
}

export function rememberPending(entry: PendingAnalysis) {
  writePending([
    ...readPending().filter((e) => e.requestId !== entry.requestId),
    entry,
  ]);
}

export function forgetPending(requestId: string) {
  writePending(readPending().filter((e) => e.requestId !== requestId));
}
