import type { TranscriptEntry } from '@/app/utils/types/main';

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

const TranscriptSection = ({ transcript }: { transcript: TranscriptEntry[] }) => {
  const speakers = [...new Set(transcript.map((entry) => entry.speaker))];

  const colorFor = (speaker: string) => {
    const known = ROLE_COLORS[speaker?.trim().toLowerCase()];
    if (known) return known;
    const index = speakers.indexOf(speaker);
    return FALLBACK_COLORS[(index < 0 ? 0 : index) % FALLBACK_COLORS.length];
  };

  return (
    <div className="bg-gray-50 rounded-lg p-5">
      <div className="text-sm space-y-6">
        {transcript.length ? (
          transcript.map((entry, index) => (
            <div key={index} className="p-4 bg-white rounded-lg shadow-sm border border-gray-100">
              <div className={`font-semibold mb-2 ${colorFor(entry.speaker)}`}>
                {entry.speaker}
              </div>
              <div className="ml-4 text-gray-700 leading-relaxed">{entry.text}</div>
            </div>
          ))
        ) : (
          <p className="text-gray-500 text-center p-8">No transcript available.</p>
        )}
      </div>
    </div>
  );
};

export default TranscriptSection;
