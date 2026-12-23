import { finishLatestRun } from "./analysisClock";
import { navigate } from "./stubs/next-navigation";
import { pause, pointAndPress, reducedMotion, type Signal } from "./tourCursor";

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

/** Point at the control with this label, then click it. */
const press = async (label: string, signal: Signal) => {
  // Skipping quickly gets here before the last click has rendered its result.
  const button = await waitFor(() => findButton(label), 2_000, signal);
  await pointAndPress(button, () => button?.click(), signal);
};

/** Poll for something the product is about to render. */
const waitFor = async <T,>(find: () => T | null, ms: number, signal: Signal) => {
  const deadline = performance.now() + ms;
  while (!signal.cancelled) {
    const found = find();
    if (found || performance.now() > deadline) return found;
    await pause(100, signal);
  }
  return null;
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
    ["Temas Clave", 1_900],
    ["Palabras de Riesgo", 1_900],
  ];
  // Skipping the wait lands here with the analysis still running.
  finishLatestRun();
  await waitFor(() => heading("Temas Clave"), 5_000, signal);
  await pause(2_200, signal);
  for (const [title, hold] of stops) {
    if (signal.cancelled) return;
    await glideTo(heading(title), 56, 1_000, signal);
    await pause(hold, signal);
  }
};

/** Open the transcript, lift the tab bar to the top, then drift down through the call. */
const readTranscript = async (signal: Signal) => {
  await press("Transcripción completa", signal);
  await pause(250, signal);
  const tab = findButton("Transcripción completa");
  await glideTo(tab, 16, 900, signal);
  await pause(1_400, signal);
  const scroller = scrollerOf(tab);
  if (scroller && !signal.cancelled) {
    await glide(scroller, scroller.scrollTop + 420, 3_600, signal);
  }
};

/** Open the dashboard, travel down its charts, then narrow it to one company. */
const readDashboard = async (signal: Signal) => {
  await press("Dashboard", signal);
  const gauge = await waitFor(() => heading("Análisis de Sentimientos"), 6_000, signal);
  await pause(3_000, signal);
  await glideTo(gauge, 340, 1_800, signal);
};

const filterDashboard = async (signal: Signal) => {
  const select = document.querySelector<HTMLSelectElement>(".demo-dashboard select");
  const scroller = scrollerOf(select);
  if (scroller) await glide(scroller, 0, 900, signal);
  await pointAndPress(select, () => select && setSelectValue(select, "Gammaworks"), signal);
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


const setSelectValue = (element: HTMLSelectElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

/** Type into the assistant a character at a time, then press Enter. */
const askAssistant = async (question: string, signal: Signal) => {
  // On a phone the three panels are tabs, and the assistant is behind its own.
  const tab = findButton("Asistente");
  if (tab?.offsetParent) await press("Asistente", signal);

  const field = document.querySelector<HTMLTextAreaElement>('textarea[placeholder="Pregúntame algo..."]');
  if (!field) return;

  // Never while the visitor is elsewhere: the demo is embedded in another
  // page, and focusing a field here would pull focus into the iframe and
  // scroll the host page back to it.
  if (document.hasFocus()) field.focus({ preventScroll: true });
  for (let i = 1; i <= question.length; i += 1) {
    if (signal.cancelled) return;
    setControlledValue(field, question.slice(0, i));
    await pause(22, signal);
  }

  await pause(350, signal);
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
    caption: "HowlX listens to support calls and tells a team what happened in them.",
    ms: 5_500,
    // Every loop starts from a clean workspace on the landing page.
    run: () => {
      restart();
      navigate("/");
    },
  },
  {
    caption: "This is where the calls live. Three are already analysed.",
    ms: 3_400,
    run: (signal) => press("Llamadas", signal),
  },
  {
    caption: "Add a recording: an audio file, or a Zoom, Teams or Meet export.",
    ms: 2_400,
    run: (signal) => press("Cargar archivo", signal),
  },
  {
    caption: "Four minutes of conversation go in. Watch what the server does with them.",
    ms: 15_800,
    run: async (signal) => {
      const button = await waitFor(() => findButton("Seleccionar Archivo"), 2_000, signal);
      await pointAndPress(button, selectFile, signal);
    },
  },
  {
    caption:
      "Out comes the report: summary, coaching, topics, emotions and the words that signal risk.",
    ms: 9_800,
    run: readReport,
  },
  {
    caption: "Behind it, the whole conversation, with who said what and when.",
    ms: 7_600,
    run: readTranscript,
  },
  {
    caption: "Anything the report leaves out, you can ask.",
    ms: 4_200,
    run: (signal) => askAssistant("¿Qué debe hacer el equipo después de esta llamada?", signal),
  },
  {
    caption:
      "Answered from this call alone, by any of six AI providers. Local models count.",
    ms: 7_500,
  },
  {
    caption: "Every call adds up. The dashboard shows how each company is really doing.",
    ms: 9_500,
    run: readDashboard,
  },
  {
    caption: "Pick Gammaworks and the problem shows: its customers are less satisfied than the rest.",
    ms: 6_500,
    run: filterDashboard,
  },
  {
    caption: "Your turn. Click anything: this is the real interface, on sample data.",
    ms: 5_000,
  },
];
