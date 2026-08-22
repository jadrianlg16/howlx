'use client';

import { useEffect, useRef } from 'react';
import { StickyNote } from 'lucide-react';
import type { TranscriptEntry } from '@/app/utils/types/main';
import { formatDurationFromSeconds } from '@/app/utils/dates';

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
  agent: 'text-blue-600',
  agente: 'text-blue-600',
  customer: 'text-purple-600',
  cliente: 'text-purple-600',
};

const FALLBACK_COLORS = [
  'text-blue-600',
  'text-purple-600',
  'text-emerald-600',
  'text-amber-600',
  'text-rose-600',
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

const TranscriptSection = ({ transcript, onAddNote, highlightSeconds }: Props) => {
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
      if (typeof entry.start !== 'number') return;
      if (entry.start <= seconds) best = index;
      if (typeof entry.end === 'number' && entry.start <= seconds && seconds <= entry.end) {
        best = index;
      }
    });
    return best;
  };

  const highlighted = highlightSeconds === null || highlightSeconds === undefined
    ? -1
    : indexAt(highlightSeconds);

  useEffect(() => {
    highlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightSeconds]);

  return (
    <div className="bg-gray-50 rounded-lg p-5">
      <div className="text-sm space-y-6">
        {transcript.length ? (
          transcript.map((entry, index) => {
            const isHighlighted = index === highlighted;
            const canPin = typeof entry.start === 'number';

            return (
              <div
                key={index}
                ref={isHighlighted ? highlightRef : undefined}
                className={`group p-4 rounded-lg shadow-sm border transition-colors ${
                  isHighlighted
                    ? 'bg-purple-50 border-purple-300'
                    : 'bg-white border-gray-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`font-semibold ${colorFor(entry.speaker)}`}>
                      {entry.speaker}
                    </span>
                    {canPin && (
                      <span className="text-xs text-gray-400 tabular-nums shrink-0">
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
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-gray-500 hover:text-purple-700 hover:bg-purple-50 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100 transition-opacity"
                      title={`Anotar en ${formatDurationFromSeconds(entry.start)}`}
                    >
                      <StickyNote size={12} />
                      Anotar
                    </button>
                  )}
                </div>

                <div className="ml-4 text-gray-700 leading-relaxed">{entry.text}</div>
              </div>
            );
          })
        ) : (
          <p className="text-gray-500 text-center p-8">No transcript available.</p>
        )}
      </div>
    </div>
  );
};

export default TranscriptSection;
