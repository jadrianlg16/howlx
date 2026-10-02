interface AIInput {
  systemPrompt: string;
  context: string;
  question: string;
}

/**
 * The one way this application talks to a model.
 *
 * It used to be the second of two. This file constructed a Gemini client
 * directly and called it, while the Python service kept a provider
 * abstraction with retries, capability declarations and schema validation.
 * Client Insight, the Feedback Manager's coaching summary and the client
 * resolver all ran here — so choosing a provider in the admin settings page
 * changed the analysis pipeline and nothing else, and every improvement to the
 * provider layer reached half the product. Adding a local transcription
 * backend made that split untenable: "run this on your own hardware" cannot be
 * half true.
 *
 * So this is now a client for `POST /generate`, which runs on whatever
 * provider the operator configured. It inherits the retry behaviour, the error
 * shape and the provider choice for free, and the model configuration lives in
 * exactly one place.
 *
 * Called from tRPC procedures on the Node server, so it talks to the API
 * container directly rather than through the browser's `/backend/*` rewrite —
 * as the upload route, `/api/analyze/start`, does.
 */

const API_URL = process.env.HOWLX_API_URL ?? "http://localhost:8000";

/** Raised so callers can decide what to show; never swallowed into prose. */
export class AIServiceError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AIServiceError";
  }
}

/** A model call can legitimately take a while; a hung one should not. */
const REQUEST_TIMEOUT_MS = 120_000;

export async function askAI({
  systemPrompt,
  context,
  question,
}: AIInput): Promise<string> {
  let response: Response;

  try {
    response = await fetch(`${API_URL}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_prompt: systemPrompt,
        // Trimmed at the same 5,000 characters as before: these prompts carry
        // whole call summaries and the ceiling is what keeps one interaction
        // from costing a fortune.
        context: context.slice(0, 5000),
        question,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("Could not reach the analysis service:", detail);
    throw new AIServiceError(`The analysis service is unreachable: ${detail}`, {
      cause: error,
    });
  }

  if (!response.ok) {
    // Rethrown rather than returned as text. Returning a sentence here made
    // every failure — a retired model, a bad key, a rate limit — look like a
    // successful answer, so nothing upstream could tell them apart.
    //
    // `detail` is a string for our own errors and an ARRAY of field problems
    // for a 422 from FastAPI's validation. Passing the array straight to Error
    // produces "[object Object]", which is how a schema mismatch turns into an
    // unreadable bug report.
    const detail = await response
      .json()
      .then((body: { detail?: unknown }) => body?.detail)
      .catch(() => null);

    const described =
      typeof detail === "string"
        ? detail
        : detail
          ? JSON.stringify(detail)
          : `The AI provider rejected the request (HTTP ${response.status})`;

    console.error("askAI failed", {
      status: response.status,
      detail: described,
      // Lengths, not contents: these prompts carry customer conversations.
      systemPromptChars: systemPrompt?.length ?? 0,
      contextChars: context?.length ?? 0,
      questionChars: question?.length ?? 0,
    });

    throw new AIServiceError(described);
  }

  const { text } = (await response.json()) as { text?: string };
  if (!text) {
    throw new AIServiceError("The model returned no content.");
  }

  return text;
}
