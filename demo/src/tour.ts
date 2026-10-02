import { navigate } from "./stubs/next-navigation";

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
  // Links too: the navbar's routes are <a> elements, and following one is a
  // click like any other.
  const buttons = Array.from(document.querySelectorAll<HTMLElement>("button, label, a"));
  return (
    buttons.find((el) => el.textContent?.trim() === label) ??
    buttons.find((el) => el.textContent?.trim().includes(label)) ??
    null
  );
};

const click = (label: string) => {
  findButton(label)?.click();
};

/* -------------------------------------------------------------------- */
/*  Scrolling the report                                                 */
/*                                                                       */
/*  The report is taller than the frame — feedback, topics, emotions,    */
/*  sentiment, outcome, risk words, summary — and a tour that never      */
/*  scrolls only ever shows the first card. These glide the workspace's  */
/*  own scrolling column the way a reader would, and stop the moment the */
/*  visitor takes over.                                                  */
/* -------------------------------------------------------------------- */

type Signal = { cancelled: boolean };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The nearest ancestor that actually scrolls — the report column. */
const scrollerOf = (element: Element | null): HTMLElement | null => {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (
      /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
  }
  return null;
};

const heading = (text: string) =>
  Array.from(document.querySelectorAll("h1, h2, h3, h4")).find(
    (el) => el.textContent?.trim() === text,
  ) ?? null;

/** Ease the scroller to `top` over `ms`, giving up if the visitor takes over. */
const glide = (scroller: HTMLElement, top: number, ms: number, signal: Signal) =>
  new Promise<void>((resolve) => {
    const from = scroller.scrollTop;
    const to = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
    if (reducedMotion() || ms <= 0) {
      scroller.scrollTop = to;
      resolve();
      return;
    }
    const start = performance.now();
    const frame = (now: number) => {
      if (signal.cancelled) return resolve();
      const t = Math.min(1, (now - start) / ms);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      scroller.scrollTop = from + (to - from) * eased;
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });

/** Bring `target` to the top of its scrolling column, `offset` px below the edge. */
const glideTo = async (target: Element | null, offset: number, ms: number, signal: Signal) => {
  const scroller = scrollerOf(target);
  if (!target || !scroller || signal.cancelled) return;
  const top =
    target.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop -
    offset;
  await glide(scroller, top, ms, signal);
};

/** Read the report top to bottom: each stop is a section heading and a pause on it. */
const readReport = async (signal: Signal) => {
  const stops: [string, number][] = [
    ["Temas Clave", 2_400],
    ["Palabras de Riesgo", 2_400],
  ];
  await sleep(2_600);
  for (const [title, hold] of stops) {
    if (signal.cancelled) return;
    await glideTo(heading(title), 56, 1_000, signal);
    await sleep(hold);
  }
};

/** Open the transcript, lift the tab bar to the top, then drift down through the call. */
const readTranscript = async (signal: Signal) => {
  click("Transcripción completa");
  await sleep(250);
  const tab = findButton("Transcripción completa");
  await glideTo(tab, 16, 900, signal);
  await sleep(1_600);
  const scroller = scrollerOf(tab);
  if (scroller && !signal.cancelled) {
    await glide(scroller, scroller.scrollTop + 420, 3_600, signal);
  }
};

/** Back to the report, from the top. */
const backToReport = async (signal: Signal) => {
  click("Reporte de la llamada");
  await sleep(50);
  const scroller = scrollerOf(findButton("Reporte de la llamada"));
  if (scroller) await glide(scroller, 0, 700, signal);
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


/** Type into the assistant a character at a time, then press Enter. */
const askAssistant = async (question: string, signal: Signal) => {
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
  run?: (signal: Signal) => void | Promise<void>;
};

export const buildTour = (restart: () => void): Step[] => [
  {
    caption:
      "The landing page. HowlX turns recorded support calls into transcripts, reports and coaching.",
    ms: 6_500,
    // Every loop starts from a clean workspace on the landing page.
    run: () => {
      restart();
      navigate("/");
    },
  },
  {
    caption:
      "Llamadas opens the call workspace. Three analysed calls sit on the left; nothing is open yet.",
    ms: 3_800,
    run: () => click("Llamadas"),
  },
  {
    caption: "A new recording goes in here — an audio file, or a Zoom, Teams or Meet export.",
    ms: 1_900,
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
    ms: 9_800,
    run: readReport,
  },
  {
    caption:
      "The diarized transcript. A second model pass renamed SPEAKER_00 and SPEAKER_01 to Agente and Cliente.",
    ms: 7_600,
    run: readTranscript,
  },
  {
    caption: "Back to the report — the assistant answers beside it.",
    ms: 1_600,
    run: backToReport,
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
    ms: 3_500,
  },
];
