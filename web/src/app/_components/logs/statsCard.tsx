import { useId } from "react";
import type { TrendData } from "@/app/utils/types/logs";
import { AreaChart, Area, ResponsiveContainer } from "recharts";

interface StatsCardProps {
  title: string;
  /** What window the value covers. The card used to claim "From last month"
   *  under numbers computed over all time, next to a hardcoded delta. */
  subtitle: string;
  value: string | number;
  /** null when there is no prior period to compare against. */
  percentChange: number | null;
  data: TrendData[];
  areaColor: string;
  gradientStart: string;
  gradientEnd: string;
}

const StatsCard: React.FC<StatsCardProps> = ({
  title,
  subtitle,
  value,
  percentChange,
  data,
  areaColor,
  gradientStart,
  gradientEnd,
}) => {
  // Not built from the title: an accented one inside `url(#…)` depends on how
  // the browser encodes it. The colons useId adds are dropped to be safe there.
  const gradientId = `gradient-${useId().replace(/:/g, "")}`;

  return (
    <div className="flex h-full flex-row rounded-lg bg-white p-4 shadow-md md:p-6">
      <div className="mr-5 flex flex-col justify-between">
        <div className="mb-2">
          <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>

        <div className="mb-4 flex flex-col items-baseline">
          <span className="text-3xl font-bold text-gray-900 md:text-5xl">
            {value}
          </span>
          {percentChange === null ? (
            <span className="ml-2 rounded bg-gray-100 px-2 py-1 text-sm text-gray-600">
              Sin periodo previo
            </span>
          ) : (
            <span
              className={`ml-2 rounded px-2 py-1 text-sm ${
                percentChange >= 0
                  ? "bg-green-100 text-green-800"
                  : "bg-red-100 text-red-800"
              }`}
            >
              {percentChange >= 0 ? "+" : ""}
              {percentChange}%
            </span>
          )}
        </div>
      </div>

      <div className="flex-grow">
        <ResponsiveContainer width="100%" height="100%" minHeight={80}>
          <AreaChart
            data={data}
            margin={{ top: 0, right: 0, left: 0, bottom: 0 }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={gradientStart} stopOpacity={0.8} />
                <stop offset="95%" stopColor={gradientEnd} stopOpacity={0.2} />
              </linearGradient>
            </defs>
            <Area
              type="monotone"
              dataKey="value"
              stroke={areaColor}
              strokeWidth={2}
              fillOpacity={1}
              fill={`url(#${gradientId})`}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default StatsCard;
