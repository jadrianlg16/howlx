import { useEffect, useState } from "react";

/**
 * The values an edit panel shows: the saved record, or the unsaved edits to it.
 *
 * The panel stays mounted while the administrator moves from one record to the
 * next, so form state of its own outlived the record it was typed for. Edits
 * are kept with the id they belong to, and dropped when editing stops, so
 * neither another record nor a cancelled edit can bring them back.
 *
 * Until the first keystroke this follows *saved*, and after it a background
 * refetch does not overwrite what is being typed.
 */
export function useDraft<T>(
  id: number,
  editing: boolean,
  saved: T,
): [T, (change: (current: T) => T) => void] {
  const [draft, setDraft] = useState<{ id: number; values: T } | null>(null);

  useEffect(() => {
    setDraft(null);
  }, [id, editing]);

  const update = (change: (current: T) => T) =>
    setDraft((prev) => ({
      id,
      values: change(prev?.id === id ? prev.values : saved),
    }));

  return [editing && draft?.id === id ? draft.values : saved, update];
}
