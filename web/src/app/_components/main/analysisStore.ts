import toast from "react-hot-toast";

import type { FileData } from "@/app/utils/types/main";
import {
  AnalysisJobError,
  followAnalysis,
  forgetPending,
  readPending,
  rememberPending,
  startAnalysis,
} from "@/app/utils/analysisJob";
import { ANALYSIS_STAGES } from "./analysisProgress";

export interface AnalysisJob {
  key: string;
  name: string;
  stage: string | null;
  /** Null while it runs. */
  error: string | null;
  /** Known once the upload finished. */
  requestId: string | null;
  /**
   * The recording, kept until the analysis succeeds. A recording made in the
   * browser exists nowhere else, so a failed analysis must not take it along.
   * Absent for an analysis picked up after a reload.
   */
  file: File | null;
  /** The server may still have the result; ask again instead of re-uploading. */
  resumable: boolean;
}

/** What the open workspace does when a job ends. */
export interface Workspace {
  onCompleted: (result: FileData, key: string) => void;
  onSettled?: (key: string) => void;
}

/**
 * The analyses this tab is waiting for.
 *
 * Kept outside React because they outlive the screen that started them: going
 * to Logs and back must neither stop an upload nor drop a failed recording. A
 * reload does clear this, so what the server is already working on is also
 * remembered in sessionStorage and picked up from there.
 */
let jobs: AnalysisJob[] = [];
/** Results that arrived with no workspace on screen to receive them. */
let undelivered: { requestId: string; result: FileData }[] = [];
let workspace: Workspace | null = null;
let nextKey = 0;
let session = new AbortController();
const listeners = new Set<() => void>();

const update = (next: AnalysisJob[]) => {
  jobs = next;
  listeners.forEach((listener) => listener());
};
const patch = (key: string, change: Partial<AnalysisJob>) =>
  update(jobs.map((job) => (job.key === key ? { ...job, ...change } : job)));
const drop = (key: string) => update(jobs.filter((job) => job.key !== key));
const find = (key: string) => jobs.find((job) => job.key === key);

/** Upload when there is no id yet, then wait for the result. */
async function run(job: AnalysisJob) {
  const { key, name, file } = job;
  const { signal } = session;
  let requestId = job.requestId;

  try {
    if (requestId === null) {
      if (!file) return;
      requestId = await startAnalysis(file);
      if (signal.aborted) return;
      rememberPending({ requestId, name });
      patch(key, { requestId });
    }

    const result = await followAnalysis(requestId, {
      signal,
      onStage: (stage) => patch(key, { stage }),
    });
    // Dismissed while it ran: nobody is waiting for it any more.
    if (result === null || !find(key)) return;

    drop(key);
    if (workspace) {
      forgetPending(requestId);
      workspace.onCompleted(result, key);
    } else {
      undelivered.push({ requestId, result });
      toast.success(`«${name}» ya está analizada. La encuentras en Llamadas.`);
    }
  } catch (error) {
    if (signal.aborted || !find(key)) return;
    console.error("Analysis did not finish:", error);

    const resumable = error instanceof AnalysisJobError && error.resumable;
    if (requestId !== null && !resumable) forgetPending(requestId);
    patch(key, {
      error: error instanceof Error ? error.message : String(error),
      resumable,
    });
    if (!workspace) toast.error(`No se pudo analizar «${name}»`);
  }
  workspace?.onSettled?.(key);
}

function add(fields: Pick<AnalysisJob, "name" | "file" | "requestId">): string {
  const job: AnalysisJob = {
    ...fields,
    key: `job-${nextKey++}`,
    stage: fields.requestId === null ? ANALYSIS_STAGES[0] : null,
    error: null,
    resumable: false,
  };
  update([...jobs, job]);
  void run(job);
  return job.key;
}

/** Returns the key of the new job. */
export const analyze = (file: File) =>
  add({ name: file.name, file, requestId: null });

export function retry(key: string) {
  const job = find(key);
  if (!job) return;
  const again: AnalysisJob = {
    ...job,
    error: null,
    stage: job.resumable ? null : ANALYSIS_STAGES[0],
    requestId: job.resumable ? job.requestId : null,
    resumable: false,
  };
  patch(key, again);
  void run(again);
}

export function dismiss(key: string) {
  const requestId = find(key)?.requestId;
  if (requestId) forgetPending(requestId);
  drop(key);
}

/** The workspace is on screen: hand it what finished, and pick up the rest. */
export function attachWorkspace(next: Workspace): () => void {
  workspace = next;

  const waiting = undelivered;
  undelivered = [];
  for (const { requestId, result } of waiting) {
    forgetPending(requestId);
    next.onCompleted(result, "");
  }
  for (const { requestId, name } of readPending()) {
    if (!jobs.some((job) => job.requestId === requestId)) {
      add({ requestId, name, file: null });
    }
  }

  return () => {
    if (workspace === next) workspace = null;
  };
}

/** Forget everything. For signing out: the next person is someone else. */
export function resetAnalyses() {
  session.abort();
  session = new AbortController();
  for (const { requestId } of readPending()) forgetPending(requestId);
  undelivered = [];
  update([]);
}

export const getJobs = () => jobs;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether closing the tab now would lose a recording for good. */
export const holdsRecording = (job: AnalysisJob) =>
  job.file !== null &&
  (job.requestId === null || (job.error !== null && !job.resumable));
