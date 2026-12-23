/**
 * The network, replaced.
 *
 * The workspace talks to three HTTP endpoints that tRPC does not cover:
 * `POST /api/analyze/start` and `GET /api/analyze/status/:id` for an upload,
 * and `POST /backend/chat` (or `/api/calls/:id/chat`, for a saved call) for the
 * assistant. They are answered here, from
 * fixtures, with the same JSON the running services return — so the real
 * polling loop, the real stage bar and the real chat submit path all execute
 * exactly as they do in production. Nothing is re-implemented in the UI.
 *
 * Requests to anything else fall through to the browser, which in a static
 * build means they 404 — deliberately: a demo should not be able to reach the
 * internet on the visitor's behalf.
 */
import { analysedCall, assistantScript } from "./fixtures/call";

/** Where each stage ends, in ms since the upload started. */
const STAGE_TIMELINE: [number, string][] = [
  [1_600, "receiving"],
  [3_200, "extracting_audio"],
  [6_300, "transcribing"],
  [7_900, "identifying_speakers"],
  [9_500, "generating_report"],
];

const runs = new Map<string, number>();
let nextRunId = 1;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/**
 * The assistant's answer.
 *
 * Two scripted exchanges cover what the tour asks. Anything a visitor types
 * themselves gets the honest answer — that this build has no model behind it —
 * rather than a canned reply pretending to be one.
 */
function answerFor(question: string): string {
  const asked = question.toLowerCase();
  const scripted = assistantScript.find(
    (turn, index) =>
      turn.role === "user" &&
      assistantScript[index + 1]?.role === "assistant" &&
      asked.trim() === turn.text.toLowerCase().trim(),
  );
  if (scripted) {
    const index = assistantScript.indexOf(scripted);
    return assistantScript[index + 1]!.text;
  }

  return [
    "Esta es una demo estática: la interfaz es la real, pero no hay modelo ni servidor detrás, así que no puedo responder algo nuevo sobre esta llamada.",
    "",
    "En la aplicación real esta pregunta va a `POST /backend/chat`, que responde con el reporte **y** la transcripción completa de esta llamada como contexto, a través del proveedor configurado — Gemini, OpenAI, Claude, Ollama o LM Studio.",
  ].join("\n");
}

export function installDemoNetwork() {
  const passthrough = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const path = url.startsWith("http") ? new URL(url).pathname : url.split("?")[0]!;

    if (path === "/api/analyze/start") {
      const id = `demo-${nextRunId++}`;
      runs.set(id, Date.now());
      return json({ request_id: id });
    }

    const status = /^\/api\/analyze\/status\/(.+)$/.exec(path);
    if (status) {
      const startedAt = runs.get(status[1]!);
      if (startedAt === undefined) return json({ detail: "unknown analysis" }, 404);

      const elapsed = Date.now() - startedAt;
      const stage = STAGE_TIMELINE.find(([until]) => elapsed < until)?.[1] ?? null;

      if (stage !== null) return json({ status: "running", stage, result: null, error: null });

      return json({
        status: "completed",
        stage: null,
        // A fresh id per run, so a second pass through the tour does not
        // collide with the file the first one left in the sidebar.
        result: { ...analysedCall, id: `${analysedCall.id}-${status[1]}` },
        error: null,
      });
    }

    if (path === "/backend/chat" || /^\/api\/calls\/\d+\/chat$/.test(path)) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: { role: string; content: string }[];
      };
      const last = body.messages?.filter((m) => m.role === "user").at(-1)?.content ?? "";
      // Long enough that the component's own "Pensando..." bubble is visible,
      // short enough not to stall the tour.
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      return json({ assistant_message: answerFor(last) });
    }

    if (path === "/api/roles") {
      return json({ userId: "demo-consultant", consultantId: "1", role: "administrator" });
    }

    return passthrough(input as RequestInfo, init);
  };
}
