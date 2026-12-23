/**
 * The demo analysis's clock.
 *
 * One timeline, read by two things: the fetch interceptor that answers the
 * product's status polls (net.ts), and the picture of the pipeline the shell
 * draws over the workspace while it waits (AnalysisTheatre.tsx). Sharing it is
 * what keeps the picture from claiming a stage the API has not reported.
 */
import { useSyncExternalStore } from "react";

export const STAGES = [
  { key: "receiving", until: 1_300 },
  { key: "extracting_audio", until: 2_900 },
  { key: "transcribing", until: 7_300 },
  { key: "identifying_speakers", until: 9_000 },
  { key: "generating_report", until: 13_200 },
] as const;

export const RUN_MS = STAGES[STAGES.length - 1]!.until;

const runs = new Map<string, number>();
let nextRunId = 1;
let latest: string | null = null;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function startRun(): string {
  const id = `demo-${nextRunId++}`;
  runs.set(id, Date.now());
  latest = id;
  notify();
  return id;
}

/** Milliseconds since `id` started, or null for a run this page never began. */
export function elapsedOf(id: string): number | null {
  const startedAt = runs.get(id);
  return startedAt === undefined ? null : Date.now() - startedAt;
}

/** Index into STAGES at `elapsed`, or STAGES.length once the run is over. */
export function stageIndexAt(elapsed: number): number {
  const index = STAGES.findIndex((stage) => elapsed < stage.until);
  return index === -1 ? STAGES.length : index;
}

/** Finish the latest run now, for a visitor who skips past the wait. */
export function finishLatestRun() {
  if (latest === null) return;
  runs.set(latest, Math.min(runs.get(latest)!, Date.now() - RUN_MS));
  notify();
}

/** Forget which run is on show; starting over must not leave one on screen. */
export function clearLatestRun() {
  latest = null;
  notify();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useLatestRun = () => useSyncExternalStore(subscribe, () => latest);
