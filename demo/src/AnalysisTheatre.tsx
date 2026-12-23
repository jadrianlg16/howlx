import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";

import { analysedCall } from "./fixtures/call";
import { RUN_MS, STAGES, elapsedOf, stageIndexAt, useLatestRun } from "./analysisClock";

/**
 * What the server is doing while the product shows a progress bar.
 *
 * This is the one picture in the demo that is not the product: the product
 * waits behind a dialog, because a real analysis takes minutes. Here the wait
 * is drawn instead, and labelled as an illustration. Everything in it comes
 * from the sample call: a bar is coloured by whoever is speaking at that
 * second of the transcript, the lines are its lines, and the fields are the
 * ones the report opens with a moment later.
 */

const BARS = 132;
const TICK_MS = 80;

// Positions in STAGES.
const EXTRACTING = 1;
const TRANSCRIBING = 2;
const SPEAKERS = 3;
const REPORT = 4;
const startOf = (stage: number) => (stage === 0 ? 0 : STAGES[stage - 1]!.until);

const LABELS = ["Receive", "Extract audio", "Transcribe", "Name speakers", "Write report"];
const HEADLINES = [
  "Receiving the recording",
  "Pulling out the speech",
  "Hearing who said what",
  "Giving the speakers names",
  "Writing the report",
];
const DETAILS = [
  "Any audio or video file",
  "16 kHz mono Opus, whatever came in",
  "Words, timings and voices",
  "SPEAKER_00 becomes Agente",
  "Every field checked against a schema",
];

const segments = analysedCall.transcript as Required<
  NonNullable<typeof analysedCall.transcript>[number]
>[];
const duration = segments[segments.length - 1]!.end;
const isAgent = (speaker: string) => speaker === "Agente";

type Bar = { height: number; tone: "agent" | "customer" | "quiet" };

/** The call as bars. Heights are decorative; colours and gaps are the transcript's. */
const bars: Bar[] = Array.from({ length: BARS }, (_, i) => {
  const at = ((i + 0.5) / BARS) * duration;
  const segment = segments.find((s) => at >= s.start && at < s.end);
  const wobble = Math.abs(Math.sin(i * 1.7) * 0.55 + Math.sin(i * 0.61 + 1) * 0.45);
  if (!segment) return { height: 5 + wobble * 5, tone: "quiet" };
  return {
    height: 24 + wobble * 76,
    tone: isAgent(segment.speaker) ? "agent" : "customer",
  };
});

/** The turns worth showing: the complaint, the cause and the fix. */
const LINES = [1, 3, 6, 8].map((index) => segments[index]!);

const report = analysedCall.report;
const clean = (value: string) => value.replace(/^\d+\.\s*/, "");

const FIELDS: { label: string; values: string[]; tone?: "risk" | "score" }[] = [
  { label: "Satisfaction", values: [`${report.satisfaction} / 10`], tone: "score" },
  { label: "Agent rating", values: [`${report.rating} / 5`], tone: "score" },
  { label: "Emotions", values: report.emotions.map(clean) },
  { label: "Risk words", values: report.riskWords.map(clean), tone: "risk" },
  { label: "Key topics", values: report.keyTopics },
];

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Time into the latest run, ticking until it is over; null when there is none. */
function useElapsed(): number | null {
  const run = useLatestRun();
  const [, tick] = useState(0);

  useEffect(() => {
    if (run === null) return;
    const timer = window.setInterval(() => {
      tick((n) => n + 1);
      if ((elapsedOf(run) ?? RUN_MS) >= RUN_MS) window.clearInterval(timer);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [run]);

  return run === null ? null : elapsedOf(run);
}

export function AnalysisTheatre({ enabled }: { enabled: boolean }) {
  const elapsed = useElapsed();
  if (!enabled || elapsed === null || elapsed >= RUN_MS) return null;
  return <Scene elapsed={elapsed} />;
}

function Scene({ elapsed }: { elapsed: number }) {
  const stage = Math.min(stageIndexAt(elapsed), STAGES.length - 1);
  const into = (index: number) =>
    Math.max(0, Math.min(1, (elapsed - startOf(index)) / (STAGES[index]!.until - startOf(index))));

  const heard = into(TRANSCRIBING);
  const shownLines = Math.min(LINES.length, Math.floor(heard * (LINES.length + 0.6)));
  const named = stage > SPEAKERS || (stage === SPEAKERS && into(SPEAKERS) > 0.3);
  const shownFields = Math.min(FIELDS.length, Math.floor(into(REPORT) * (FIELDS.length + 1.6)));

  return (
    <div className="theatre absolute inset-0 z-[60] overflow-y-auto font-normal text-white">
      <div className="mx-auto flex min-h-full max-w-[1120px] flex-col justify-center gap-4 px-4 py-4 sm:gap-6 sm:px-10 sm:py-6">
        <ol className="flex items-center gap-2 sm:gap-3" aria-hidden>
          {LABELS.map((label, index) => (
            <li
              key={label}
              className={`flex min-w-0 flex-1 flex-col gap-2 text-xs transition-colors duration-500 ${
                index <= stage ? "text-white" : "text-white/45"
              }`}
            >
              <span className="h-[3px] overflow-hidden rounded-full bg-white/15">
                <span
                  className="block h-full origin-left bg-primary-light"
                  style={{ transform: `scaleX(${into(index)})` }}
                />
              </span>
              <span className="hidden items-center gap-1.5 md:flex">
                {index < stage && <Check size={13} className="text-primary-light" />}
                {label}
              </span>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <h2
            key={stage}
            className="theatre-rise text-2xl font-semibold tracking-tight sm:text-4xl"
          >
            {HEADLINES[stage]}
          </h2>
          <p key={`detail-${stage}`} className="theatre-rise text-sm text-white/70 sm:text-base">
            {DETAILS[stage]}
          </p>
        </div>

        <Waveform received={into(0)} cleaned={stage >= EXTRACTING} heard={heard} named={named} />

        <div className="grid min-h-0 gap-4 md:h-[250px] md:grid-cols-[1.25fr_1fr] md:gap-10">
          <div className="hidden flex-col gap-3 sm:flex" aria-hidden>
            {LINES.slice(0, shownLines).map((line) => (
              <p
                key={line.start}
                className="theatre-rise grid grid-cols-[3rem_1fr] gap-x-3 text-sm leading-snug"
              >
                <span className="pt-px tabular-nums text-white/50">{clock(line.start)}</span>
                <span className="line-clamp-2 text-white/85">
                  <span
                    className={`mr-2 font-semibold transition-colors duration-500 ${
                      !named
                        ? "text-white/60"
                        : isAgent(line.speaker)
                          ? "text-primary-extralight"
                          : "text-amber-300"
                    }`}
                  >
                    {named ? line.speaker : isAgent(line.speaker) ? "SPEAKER_00" : "SPEAKER_01"}
                  </span>
                  {line.text}
                </span>
              </p>
            ))}
          </div>

          <dl className="grid min-h-[230px] grid-cols-2 content-start gap-x-4 gap-y-3 md:min-h-0" aria-hidden>
            {FIELDS.slice(0, shownFields).map((field) => (
              <div
                key={field.label}
                className={`theatre-rise ${field.tone === "score" ? "" : "col-span-2"}`}
              >
                <dt className="text-xs text-white/60">{field.label}</dt>
                <dd
                  className={
                    field.tone === "score"
                      ? "text-3xl font-semibold tabular-nums sm:text-4xl"
                      : "mt-1 flex flex-wrap gap-1.5"
                  }
                >
                  {field.tone === "score"
                    ? field.values[0]
                    : field.values.map((value) => (
                        <span
                          key={value}
                          className={`rounded-md px-2 py-0.5 text-[13px] ${
                            field.tone === "risk"
                              ? "bg-rose-400/20 text-rose-200"
                              : "bg-white/10 text-white/90"
                          }`}
                        >
                          {value}
                        </span>
                      ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="order-first text-xs text-white/55 sm:order-none">
          Illustration of the server&apos;s work, sped up. A real recording takes minutes.
        </p>
      </div>
    </div>
  );
}

const TONES = {
  agent: "#C67CFF",
  customer: "#FCD34D",
  quiet: "rgba(255,255,255,0.28)",
} as const;

function Waveform({
  received,
  cleaned,
  heard,
  named,
}: {
  received: number;
  cleaned: boolean;
  heard: number;
  named: boolean;
}) {
  // Whole bars only, so a tick that uncovers nothing new re-renders nothing.
  const arrived = Math.ceil(received * BARS);
  const played = Math.floor(heard * BARS);

  const drawn = useMemo(
    () =>
      bars.map((bar, index) => (
        <span
          key={index}
          className="theatre-bar min-w-0 flex-1 rounded-full"
          style={{
            height: `${bar.height}%`,
            transform: `scaleY(${index >= arrived ? 0.02 : cleaned ? 1 : 0.7})`,
            backgroundColor:
              index < played ? TONES[bar.tone] : `rgba(255,255,255,${cleaned ? 0.34 : 0.2})`,
          }}
        />
      )),
    [arrived, cleaned, played],
  );

  return (
    <div aria-hidden>
      <div className="relative">
        <div className="flex h-20 items-center gap-px sm:h-32 sm:gap-[3px]">{drawn}</div>
        {heard > 0 && heard < 1 && (
          <span
            className="absolute inset-y-0 w-0.5 rounded-full bg-white shadow-[0_0_16px_3px_rgba(198,124,255,0.8)]"
            style={{ left: `${heard * 100}%` }}
          />
        )}
      </div>
      <div className="mt-2 flex justify-between text-xs tabular-nums text-white/60">
        <span>{clock(heard * duration)}</span>
        <span
          className="flex gap-4 transition-opacity duration-500"
          style={{ opacity: named ? 1 : 0 }}
        >
          <span className="text-primary-extralight">Agente</span>
          <span className="text-amber-300">Cliente</span>
        </span>
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}
