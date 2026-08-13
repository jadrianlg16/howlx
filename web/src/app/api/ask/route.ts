// api/ask.ts
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import OpenAI from "openai";

// This route talks to OpenRouter, not OpenAI — a genuine sk-... key returns
// 401 here. Constructed lazily: at module scope the SDK throws when the key is
// unset, which failed `next build` at the page-data collection step.
function getClient(): OpenAI | null {
  const apiKey = process.env.OPENROUTER_API_KEY ?? process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  return new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer": process.env.SITE_URL ?? "http://localhost:5029",
      "X-Title": "Howl AI",
    },
  });
}

interface Message {
  role: "user" | "assistant" | "system";
  content: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as { messages: Message[] };
    const { messages } = body;

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json(
        { error: "Formato de mensajes inválido" },
        { status: 400 }
      );
    }

    const openai = getClient();
    if (!openai) {
      return NextResponse.json(
        { error: "Falta OPENROUTER_API_KEY. Configúrala en .env para usar este endpoint." },
        { status: 503 }
      );
    }

    console.log("🧾 Mensajes enviados a Deepseek:", JSON.stringify(messages, null, 2));

    const completion = await openai.chat.completions.create({
      model: "deepseek/deepseek-r1:free",
      messages,
    });

    const content = completion.choices?.[0]?.message?.content;

    if (!content) {
      console.warn("⚠️ No se recibió content de Deepseek", completion);
      throw new Error("No se recibió contenido de respuesta.");
    }

    return NextResponse.json({ content });
  } catch (error) {
    if (error instanceof Error) {
      console.error("💥 Error en /api/ask:", error.message);
    } else {
      console.error("💥 Error en /api/ask:", error);
    }
    return NextResponse.json(
      { error: "Deepseek no respondió correctamente." },
      { status: 500 }
    );
  }
}