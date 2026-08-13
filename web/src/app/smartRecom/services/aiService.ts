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
  try {
    response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });
  } catch (error) {
    // Rethrown rather than returned as text. Returning a sentence here made
    // every failure — a retired model, a bad key, a rate limit — look like a
    // successful answer, so nothing upstream could tell them apart.
    const detail = error instanceof Error ? error.message : String(error);
    console.error('Gemini request failed:', detail);
    throw new AIServiceError(`The AI provider rejected the request: ${detail}`, { cause: error });
  }

  const text = response?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    console.error('Gemini returned no content:', JSON.stringify(response)?.slice(0, 400));
    throw new AIServiceError('The model returned no content (often a safety block).');
  }

  return text;
}
