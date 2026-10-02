interface Props {
  avgSatisfaction: number;
  /** Absolute change against the previous period, or null when there wasn't one. */
  delta: number | null;
}

/**
 * `calls.satisfaction` is a 0-10 score.
 *
 * This bar was five segments wide, each worth one point of a 1-5 scale, so any
 * real average filled every segment and the bar sat permanently saturated —
 * a 6.7 and a 10.0 looked identical. It also printed a delta against a period
 * with no calls in it, which is how "+9.00 vs período anterior" appeared next
 * to a single call.
 */
const SCALE_MAX = 10;

/** Red through amber to green across the ten segments. */
function segmentColor(index: number): string {
  const t = index / (SCALE_MAX - 1);
  const hue = 350 + t * 145; // 350° red → 135° green, going the long way round
  return `hsl(${hue % 360} 75% 55%)`;
}

export function SatisfactionScoreBar({ avgSatisfaction, delta }: Props) {
  const getDeltaStyle = (deltaValue: number) => {
    if (deltaValue > 0) return "bg-green-100 text-green-700";
    if (deltaValue < 0) return "bg-red-100 text-red-600";
    return "bg-blue-100 text-blue-600";
  };

  const formatDelta = (deltaValue: number) => {
    const sign = deltaValue >= 0 ? "+" : "";
    return `${sign}${deltaValue.toFixed(2)}`;
  };

  /** How much of segment `index` (worth one point) the average covers. */
  const getRectangleFill = (index: number) => {
    if (avgSatisfaction <= index) return 0;
    if (avgSatisfaction >= index + 1) return 1;
    return avgSatisfaction - index;
  };

  return (
    <div className="relative w-full rounded-xl border border-gray-100 bg-white p-5 shadow-md">
      {/* Delta badge - positioned absolutely in top right */}
      <div className="absolute right-3 top-3">
        {delta === null ? (
          <span className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-600">
            Sin periodo previo
          </span>
        ) : (
          <span
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${getDeltaStyle(delta)}`}
          >
            {formatDelta(delta)}
          </span>
        )}
      </div>

      {/* Main content - two containers */}
      <div className="mb-5 flex items-start justify-between">
        {/* Left container: Title and gray text */}
        <div className="flex-1">
          <h3 className="mb-1 text-lg font-bold text-gray-800">
            Satisfacción Promedio
          </h3>
          <div className="text-sm font-medium text-gray-500">
            {delta === null
              ? "Primer periodo con datos"
              : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} vs período anterior`}
          </div>
        </div>

        {/* Right container: Big number */}
        <div className="text-right">
          <div className="mt-3 text-4xl font-black leading-tight text-gray-900">
            {avgSatisfaction.toFixed(1)}
            <span className="text-lg font-semibold text-gray-400">
              {" "}
              / {SCALE_MAX}
            </span>
          </div>
        </div>
      </div>

      {/* Color bar - one segment per point of the 0-10 scale */}
      <div className="flex gap-2">
        {Array.from({ length: SCALE_MAX }, (_, idx) => {
          const fillPercentage = getRectangleFill(idx);
          return (
            <div
              key={idx}
              className="h-5 flex-1 overflow-hidden rounded-lg bg-gray-100"
            >
              <div
                className="duration-400 h-full rounded-lg transition-all ease-out"
                style={{
                  backgroundColor: segmentColor(idx),
                  width: `${fillPercentage * 100}%`,
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
