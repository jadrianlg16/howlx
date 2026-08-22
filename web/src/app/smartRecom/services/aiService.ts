import { GoogleGenAI } from '@google/genai';

interface AIInput {
  systemPrompt: string;
  context: string;
  question: string;
}

/**
 * A moving alias, matching the Python service's default.
 *
 * This was pinned to 'gemini-2.0-flash', which Google has since retired — the
 * API answers 404 "no longer available". Every smartRecom feature was calling
 * a dead model, and the catch below turned that into a friendly sentence, so
 * Client Insight, the Feedback Manager summary and the client resolver all
 * rendered an error message as though it were AI output.
 */
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';

/** Raised so callers can decide what to show; never swallowed into prose. */
export class AIServiceError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AIServiceError';
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY ?? '',
});

/**
 * Retry policy for this path.
 *
 * `api/app/providers/google.py` grew one of these after a free-tier quota trip
 * failed an upload mid-analysis; this second, independent Gemini path never
 * did. It matters more here, not less: Client Insight fires four askAI calls
 * inside a Promise.all plus the resolver, so one interaction spends five or
 * six requests in the same second and trips the free tier's PER-MINUTE limit
 * on its own. Observed live — the insight panel returned
 * "got status: 429 Too Many Requests" while a single request to the same key
 * succeeded seconds later.
 */
const MAX_ATTEMPTS = 3;
const MAX_BACKOFF_MS = 60_000;

const RETRYABLE = [429, 500, 502, 503, 504];

/** Read an HTTP status out of whatever shape the SDK threw. */
function statusOf(error: unknown): number | null {
  const candidate = error as { status?: unknown; code?: unknown } | null;
  for (const value of [candidate?.status, candidate?.code]) {
    if (typeof value === 'number') return value;
  }

  const message = error instanceof Error ? error.message : String(error);
  const match = /\b(4\d{2}|5\d{2})\b/.exec(message);
  return match ? Number(match[1]) : null;
}

/**
 * Honour the server's own retry hint when it gives one — Gemini answers
 * "Please retry in 31.5s", which beats guessing: a blind exponential either
 * gives up too early or sleeps far longer than needed.
 */
function backoffMs(error: unknown, attempt: number): number {
  const message = error instanceof Error ? error.message : String(error);
  const hint = /retry in ([\d.]+)s/i.exec(message);

  const base = hint?.[1]
    ? Number(hint[1]) * 1000 + 1000
    : 1000 * 2 ** attempt + Math.floor(Math.random() * 250);

  // A daily-quota error can suggest hours; waiting that long is a hang.
  return Math.min(base, MAX_BACKOFF_MS);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function askAI({ systemPrompt, context, question }: AIInput): Promise<string> {
  if (!process.env.GEMINI_API_KEY) {
    throw new AIServiceError('GEMINI_API_KEY is not configured.');
  }

  const prompt = `${systemPrompt}

Contexto:
${context.slice(0, 5000)}

Pregunta:
${question}`;

  let response;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
      });
      lastError = null;
      break;
    } catch (error) {
      lastError = error;

      const status = statusOf(error);
      const isLastAttempt = attempt === MAX_ATTEMPTS - 1;

      // 403 and other client errors will not fix themselves; a bad key stays
      // a bad key however long you wait.
      if (status === null || !RETRYABLE.includes(status) || isLastAttempt) {
        break;
      }

      const delay = backoffMs(error, attempt);
      console.warn(`Gemini returned ${status}; retrying in ${Math.round(delay)}ms`);
      await sleep(delay);
    }
  }

  if (lastError) {
    // Rethrown rather than returned as text. Returning a sentence here made
    // every failure — a retired model, a bad key, a rate limit — look like a
    // successful answer, so nothing upstream could tell them apart.
    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    console.error('Gemini request failed:', detail);
    throw new AIServiceError(`The AI provider rejected the request: ${detail}`, { cause: lastError });
  }

  const text = response?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    console.error('Gemini returned no content:', JSON.stringify(response)?.slice(0, 400));
    throw new AIServiceError('The model returned no content (often a safety block).');
  }

  return text;
}
