// Backs the per-call AI assistant panel (aiAssistant.tsx -> utils/deepseek.ts).
//
// This used to build an OpenAI client pointed at OpenRouter and ask for
// `deepseek/deepseek-r1:free`, which needed an OpenRouter key that was never
// configured — so the assistant answered "Ocurrió un error al consultar la IA"
// on every message, including in the project's own demo screenshots. A real
// OpenAI key would not have helped either; it 401s against OpenRouter.
//
// It now runs on Gemini with the same GEMINI_API_KEY as the rest of the
// product, so one key covers everything.
//
// The request and response shapes are unchanged: { messages } in,
// { content } out, so deepseek.ts and its callers did not need touching.
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

interface Message {
  role: "user" | "assistant" | "system";
  content: string;
}

/** Matches the FastAPI service's default, so both halves use the same model. */
const MODEL = process.env.GEMINI_MODEL ?? "gemini-flash-latest";

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Falta GEMINI_API_KEY. Configúrala en .env para usar el asistente." },
      { status: 503 },
    );
  }

  let messages: Message[];
  try {
    ({ messages } = (await req.json()) as { messages: Message[] });
  } catch {
    return NextResponse.json({ error: "Cuerpo de petición inválido" }, { status: 400 });
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: "Formato de mensajes inválido" }, { status: 400 });
  }

  try {
    // Gemini takes the system prompt out of band rather than as a turn, and
    // rejects a history that opens with a model turn — so system messages are
    // hoisted and any leading assistant turn is dropped.
    const systemInstruction = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");

    const turns = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.content }],
      }));

    while (turns.length > 0 && turns[0]!.role === "model") turns.shift();

    if (turns.length === 0) {
      return NextResponse.json({ error: "No hay mensajes del usuario" }, { status: 400 });
    }

    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
      model: MODEL,
      ...(systemInstruction ? { systemInstruction } : {}),
    });

    const result = await model.generateContent({ contents: turns });
    const content = result.response.text();

    if (!content) {
      // Usually a safety block rather than a fault, so it is reported as an
      // empty answer rather than a server error.
      console.warn("Gemini returned no content for /api/ask");
      return NextResponse.json(
        { error: "El modelo no devolvió una respuesta." },
        { status: 502 },
      );
    }

    return NextResponse.json({ content });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("/api/ask failed:", message);
    return NextResponse.json(
      { error: "El asistente no pudo responder." },
      { status: 502 },
    );
  }
}
