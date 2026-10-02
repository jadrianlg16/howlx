/**
 * The guided run.
 *
 * Every step drives the real interface the way a person would — it finds a
 * button by the label the product actually shows and clicks it. Nothing here
 * reaches into React state, so a step that can no longer find its target is a
 * step that quietly does nothing, and the demo keeps running interactively
 * instead of breaking.
 */

const findButton = (label: string): HTMLElement | null => {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>("button, label"));
  return (
    buttons.find((el) => el.textContent?.trim() === label) ??
    buttons.find((el) => el.textContent?.trim().includes(label)) ??
    null
  );
};

const click = (label: string) => {
  findButton(label)?.click();
};

/**
 * Hand the real <input type="file"> a file, the way the browser would.
 *
 * This is the one place the tour cannot use a click: a file picker is a native
 * dialog no script may open. The input is given a File through a DataTransfer
 * and told to fire `change`, which is precisely what the browser does after
 * the visitor chooses something — so `handleFileChange` and everything
 * downstream of it runs untouched.
 */
const selectFile = () => {
  const input = document.getElementById("fileInput") as HTMLInputElement | null;
  if (!input) return;

  try {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([new Uint8Array([0, 0, 0, 0])], "llamada-2026-08-22.m4a", { type: "audio/mp4" }),
    );
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  } catch {
    // Some browsers refuse the assignment; the demo simply stays on the
    // upload screen rather than crashing.
  }
};

/** Set a React-controlled field's value so React sees the change. */
const setControlledValue = (element: HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Type into the assistant a character at a time, then press Enter. */
const askAssistant = async (question: string, signal: { cancelled: boolean }) => {
  const field = document.querySelector<HTMLTextAreaElement>('textarea[placeholder="Pregúntame algo..."]');
  if (!field) return;

  // Never while the visitor is elsewhere: the demo is embedded in another
  // page, and focusing a field here would pull focus into the iframe and
  // scroll the host page back to it.
  if (document.hasFocus()) field.focus({ preventScroll: true });
  for (let i = 1; i <= question.length; i += 1) {
    if (signal.cancelled) return;
    setControlledValue(field, question.slice(0, i));
    await sleep(22);
  }

  await sleep(350);
  if (signal.cancelled) return;
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
};

export type Step = {
  /** Shown in the caption bar while the step is on screen. */
  caption: string;
  /** How long the step holds before the next one begins. */
  ms: number;
  run?: (signal: { cancelled: boolean }) => void | Promise<void>;
};

export const buildTour = (restart: () => void): Step[] => [
  {
    caption:
      "The call workspace. Three analysed calls sit on the left; nothing is open yet.",
    ms: 3_200,
  },
  {
    caption: "A new recording goes in here — an audio file, or a Zoom, Teams or Meet export.",
    ms: 1_700,
    run: () => click("Cargar archivo"),
  },
  {
    caption:
      "The server demuxes the audio track and re-encodes it to 16 kHz mono Opus before any model sees it.",
    ms: 1_600,
    run: selectFile,
  },
  {
    caption:
      "Five stages, each reported by the API: receive, extract audio, transcribe with diarization, name the speakers, write the report.",
    ms: 11_300,
  },
  {
    caption:
      "The report: summary, coaching feedback, topics, emotions, risk words, a 0–5 agent rating and a 0–10 satisfaction score — every field validated, not free text.",
    ms: 7_500,
  },
  {
    caption:
      "The diarized transcript. A second model pass renamed SPEAKER_00 and SPEAKER_01 to Agente and Cliente.",
    ms: 7_000,
    run: () => click("Transcripción completa"),
  },
  {
    caption: "Back to the report — the assistant answers beside it.",
    ms: 1_400,
    run: () => click("Reporte de la llamada"),
  },
  {
    caption: "Ask the call a question…",
    ms: 3_600,
    run: (signal) => askAssistant("¿Qué debe hacer el equipo después de esta llamada?", signal),
  },
  {
    caption:
      "…answered from this call's report and its full transcript, through whichever provider is configured — Gemini, OpenAI, Claude, Ollama or LM Studio.",
    ms: 9_000,
  },
  {
    caption: "That is the loop. Take over whenever you like — this interface is live.",
    ms: 3_000,
    run: restart,
  },
];
