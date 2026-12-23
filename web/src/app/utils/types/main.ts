export interface TranscriptEntry {
  speaker: string;
  text: string;
  /** Segment bounds in seconds, as the analysis API emits them. */
  start?: number;
  end?: number;
}

export interface Report {
  feedback: string;
  keyTopics: string[];
  emotions: string[];
  sentiment: string;
  output: string;
  riskWords: string[];
  summary: string;
  /**
   * Agent performance, 0-5. Null for a call opened from the database, which
   * has no column for it: unknown, not zero.
   */
  rating: number | null;
  /**
   * Customer satisfaction, 0-10, and the number the rest of the product
   * actually measures: it becomes `calls.satisfaction`, which feeds the
   * dashboards, and `callLogs/route.ts:83` calls a call Positive at >= 7.
   *
   * It was missing from this interface, so TypeScript could not see the field
   * the API had started returning and `reportDisplay.tsx` went on saving a
   * hardcoded 10 for every call.
   */
  satisfaction: number;
}

export interface FileData {
  /**
   * The analysis id returned by POST /upload — a uuid4 hex string, and the
   * key /backend/chat loads the cached report by. It was typed `number`, so
   * `files.find(f => f.id === selectedFileId)` compared a string to a number
   * and never matched.
   */
  id: string;
  name: string;
  date: string;
  type: string;
  duration: string;

  report: Report;
  transcript?: TranscriptEntry[];
  /** How many parts a call too long for the model's window was read in. */
  analysis_parts?: number;
  /** The report was written from notes, even if the call was a single part. */
  scored_from_notes?: boolean;
  /** The `calls` row this analysis was saved as, once it has been. */
  savedCallId?: number;
  messages?: {
    role: "user" | "assistant";
    text: string;
  }[];
}
