"use client";

import { useEffect, useRef } from "react";
import { StickyNote } from "lucide-react";
import type { TranscriptEntry } from "@/app/utils/types/main";
import { formatDurationFromSeconds } from "@/app/utils/dates";
import { scrollWithin } from "@/app/utils/scrollWithin";

/**
 * Colour per speaker.
 *
 * The test used to be `entry.speaker === 'Alex'` — a name from the dummy data
 * the panel was built against, which no real transcript ever contains. Every
 * speaker therefore fell to the same purple, and the one thing the diarized
 * transcript exists to show, who is talking, was invisible.
 *
 * The relabel pass renames SPEAKER_00/01 to Agent/Customer, but it is allowed
 * to degrade: on failure the raw ids survive. So this keys off the label it
 * actually finds, and falls back to a stable colour per distinct speaker so a
 * three-party call or an unrelabelled one still reads.
 */
const ROLE_COLORS: Record<string, string> = {
  agent: "text-blue-600",
  agente: "text-blue-600",
  customer: "text-purple-600",
  cliente: "text-purple-600",
};

const FALLBACK_COLORS = [
  "text-blue-600",
  "text-purple-600",
  "text-emerald-600",
  "text-amber-600",
  "text-rose-600",
];

interface Props {
  transcript: TranscriptEntry[];
  /**
   * Pin a note to a segment. Omitted where notes make no sense — the button
   * only appears when there is somewhere for the note to go.
   */
  onAddNote?: (seconds: number) => void;
  /**
   * Scroll to and highlight the segment covering this second, so a note's
   * timestamp can take you to the moment it is about.
   */
  highlightSeconds?: number | null;
}

const TranscriptSection = ({
  transcript,
  onAddNote,
  highlightSeconds,
}: Props) => {
  const speakers = [...new Set(transcript.map((entry) => entry.speaker))];
  const highlightRef = useRef<HTMLDivElement>(null);

  const colorFor = (speaker: string) => {
    const known = ROLE_COLORS[speaker?.trim().toLowerCase()];
    if (known) return known;
    const index = speakers.indexOf(speaker);
    return FALLBACK_COLORS[(index < 0 ? 0 : index) % FALLBACK_COLORS.length];
  };

  /**
   * The segment a given second falls inside.
   *
   * Bounds rather than equality: a note pinned at 72s belongs to whichever
   * segment spans 72s, and the last segment that started before it if the
   * timings have a gap. Returns -1 when nothing matches, which renders as no
   * highlight rather than a wrong one.
   */
  const indexAt = (seconds: number): number => {
    let best = -1;
    transcript.forEach((entry, index) => {
      if (typeof entry.start !== "number") return;
      if (entry.start <= seconds) best = index;
      if (
        typeof entry.end === "number" &&
        entry.start <= seconds &&
        seconds <= entry.end
      ) {
        best = index;
      }
    });
    return best;
  };

  const highlighted =
    highlightSeconds === null || highlightSeconds === undefined
      ? -1
      : indexAt(highlightSeconds);

  useEffect(() => {
    // Within the report pane only, never the page around it.
    scrollWithin(highlightRef.current, { block: "center" });
  }, [highlightSeconds]);

  return (
    <div className="rounded-lg bg-gray-50 p-5">
      <div className="space-y-6 text-sm">
        {transcript.length ? (
          transcript.map((entry, index) => {
            const isHighlighted = index === highlighted;
            const canPin = typeof entry.start === "number";

            return (
              <div
                key={index}
                ref={isHighlighted ? highlightRef : undefined}
                className={`group rounded-lg border p-4 shadow-sm transition-colors ${
                  isHighlighted
                    ? "border-purple-300 bg-purple-50"
                    : "border-gray-100 bg-white"
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`font-semibold ${colorFor(entry.speaker)}`}
                    >
                      {entry.speaker}
                    </span>
                    {canPin && (
                      <span className="shrink-0 text-xs tabular-nums text-gray-400">
                        {formatDurationFromSeconds(entry.start)}
                      </span>
                    )}
                  </div>

                  {/*
                    Always rendered on touch, revealed on hover elsewhere:
                    group-hover alone leaves the control unreachable on a
                    phone, which is the primary device.
                  */}
                  {onAddNote && canPin && (
                    <button
                      onClick={() => onAddNote(Math.round(entry.start!))}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-500 opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-700 md:opacity-0 md:focus:opacity-100 md:group-hover:opacity-100"
                      title={`Anotar en ${formatDurationFromSeconds(entry.start)}`}
                    >
                      <StickyNote size={12} />
                      Anotar
                    </button>
                  )}
                </div>

                <div className="ml-4 leading-relaxed text-gray-700">
                  {entry.text}
                </div>
              </div>
            );
          })
        ) : (
          <p className="p-8 text-center text-gray-500">
            No hay transcripción disponible.
          </p>
        )}
      </div>
    </div>
  );
};

export default TranscriptSection;
