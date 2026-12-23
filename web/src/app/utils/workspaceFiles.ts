import type { FileData } from "@/app/utils/types/main";

/** Whether the call has a row in the database, so closing it loses nothing. */
export const isSaved = (file: FileData): boolean =>
  file.savedCallId !== undefined || file.id.startsWith("saved-");

/**
 * Add a call to the ones open in the workspace, keeping at most *max*.
 *
 * What gives way is the oldest saved call, which can be reopened at any time.
 * An unsaved analysis exists only here, so it goes last, and only when there
 * is nothing else to drop.
 */
export function addFile(
  files: FileData[],
  file: FileData,
  max: number,
): FileData[] {
  const next = [...files.filter((entry) => entry.id !== file.id), file];
  while (next.length > max) {
    // The newcomer is last and is never the one to go.
    const saved = next.findIndex((e, i) => i < next.length - 1 && isSaved(e));
    next.splice(Math.max(saved, 0), 1);
  }
  return next;
}
