import { useEffect, useRef, useSyncExternalStore } from "react";

import { useUnloadWarning } from "@/app/utils/useUnloadWarning";
import {
  analyze,
  attachWorkspace,
  dismiss,
  getJobs,
  holdsRecording,
  retry,
  subscribe,
  type AnalysisJob,
  type Workspace,
} from "./analysisStore";

const NONE: AnalysisJob[] = [];

/** The running and failed analyses, for the workspace that shows them. */
export function useAnalysisJobs(workspace: Workspace) {
  const jobs = useSyncExternalStore(subscribe, getJobs, () => NONE);

  // The latest callbacks, so a job started many renders ago calls these ones.
  const latest = useRef(workspace);
  latest.current = workspace;

  useEffect(
    () =>
      attachWorkspace({
        onCompleted: (result, key) => latest.current.onCompleted(result, key),
        onSettled: (key) => latest.current.onSettled?.(key),
      }),
    [],
  );

  useUnloadWarning(jobs.some(holdsRecording));

  return { jobs, analyze, retry, dismiss };
}
