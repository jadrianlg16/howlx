interface Props {
  label: string;
  value: string | number;
  delta?: number;
  icon?: React.ReactNode;
  prev: number | string;
}

export function StatCard({ label, value, delta, icon, prev }: Props) {
  const getDeltaStyle = (deltaValue: number) => {
    if (deltaValue > 0) {
      return "bg-green-100 text-green-700"; // Positive values
    } else if (deltaValue < 0) {
      return "bg-red-100 text-red-600"; // Negative values
    } else {
      return "bg-blue-100 text-blue-600"; // Zero values
    }
  };

  const formatDelta = (deltaValue: number) => {
    const sign = deltaValue >= 0 ? "+" : "";
    return `${sign}${deltaValue.toFixed(1)}%`;
  };

  return (
    <div className="relative w-full rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      {/* Delta badge - positioned absolutely in top right */}
      <div className="absolute right-4 top-4">
        {typeof delta === "number" ? (
          <span
            className={`rounded-md px-2.5 py-1 text-xs font-semibold ${getDeltaStyle(delta)}`}
          >
            {formatDelta(delta)}
          </span>
        ) : (
          <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-500">
            Nuevo
          </span>
        )}
      </div>

      {/* Header with icon and label */}
      <div className="mb-4 flex items-center gap-2">
        {icon && <div className="text-base text-gray-500">{icon}</div>}
        <span className="text-sm font-medium text-gray-600">{label}</span>
      </div>

      {/* Main value */}
      <div className="mb-2">
        <div className="text-3xl font-bold leading-tight">{value}</div>
      </div>

      {/* Previous period comparison */}
      <div className="text-sm text-gray-400">{prev} vs período anterior</div>
    </div>
  );
}
