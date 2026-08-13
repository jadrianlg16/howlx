export interface TranscriptEntry {
    speaker: string;
    text: string;
  }
  
export interface Report {
  feedback: string;
  keyTopics: string[];
  emotions: string[];
  sentiment: string;
  output: string;
  riskWords: string[];
  summary: string;
  /** Agent performance, 0-5. Displayed on the report card. */
  rating: number;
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
  id: number;
  name: string;
  date: string;
  type: string;
  duration: string;
  
  report: Report;
  transcript?: TranscriptEntry[]; 
  messages?: {
    role: "user" | "assistant";
    text: string;
  }[];
}