import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { useState } from "react";
import type { TooltipProps } from "recharts";

// Updated color scheme to match the image
const COLORS: Record<string, string> = {
  Technology: "#6366F1",
  "Customer Support": "#8B5CF6",
  HR: "#A855F7",
  Sales: "#C084FC",
  Finance: "#E879F9",
  Marketing: "#F472B6",
  Operations: "#FB7185",
  Other: "#FBBF24",
};

interface DataItem {
  name: string;
  value: number;
}

interface Props {
  data: DataItem[];
  totalCalls?: number;
  title?: string;
}

export function CategoryPieChart({
  data,
  totalCalls,
  title = "Distribución por Categorías",
}: Props) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <h3 className="mb-4 text-lg font-semibold text-gray-800">{title}</h3>
        <div className="flex h-64 items-center justify-center">
          <p className="text-sm text-gray-500">No hay datos para mostrar.</p>
        </div>
      </div>
    );
  }

  const total = totalCalls || data.reduce((sum, item) => sum + item.value, 0);

  const dataWithPercentages = data.map((item) => ({
    ...item,
    percentage: ((item.value / total) * 100).toFixed(1),
  }));

  const CustomTooltip = ({ active, payload }: TooltipProps<number, string>) => {
    if (active && payload && payload.length) {
      const data = payload[0];
      return (
        <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
          <p className="text-sm font-medium text-gray-800">{data?.name}</p>
          <p className="text-sm font-semibold text-purple-600">
            {data?.value} ({data?.payload.percentage}%)
          </p>
        </div>
      );
    }
    return null;
  };

  const handlePieClick = (_: unknown, index: number) => {
    setActiveIndex(activeIndex === index ? null : index);
  };

  const handleMouseEnter = (_: unknown, index: number) => {
    setHoveredIndex(index);
  };

  const handleMouseLeave = () => {
    setHoveredIndex(null);
  };

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
      <div className="mb-6">
        <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
        <p className="mt-1 text-sm text-gray-500">
          Total: {total.toLocaleString()} elementos
        </p>
      </div>

      <div className="flex flex-col items-center">
        <div className="mb-6 h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={dataWithPercentages}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={80}
                outerRadius={120}
                paddingAngle={2}
                onClick={handlePieClick}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
              >
                {dataWithPercentages.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={COLORS[entry.name] || "#E2E8F0"}
                    stroke={activeIndex === index ? "#374151" : "transparent"}
                    strokeWidth={activeIndex === index ? 2 : 0}
                    style={{
                      filter:
                        hoveredIndex === index ? "brightness(1.1)" : "none",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  />
                ))}
              </Pie>
              <Tooltip content={<CustomTooltip />} />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {activeIndex !== null && dataWithPercentages[activeIndex] && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 transform text-center">
            <p className="text-lg font-bold text-gray-900">
              {dataWithPercentages[activeIndex].name}
            </p>
            <p className="text-sm text-gray-600">
              {dataWithPercentages[activeIndex].percentage}%
            </p>
            <p className="text-xs text-gray-500">
              ({dataWithPercentages[activeIndex].value}/{total})
            </p>
          </div>
        )}

        <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {dataWithPercentages.map((entry, index) => (
            <div
              key={entry.name}
              className={`flex cursor-pointer items-center gap-2 rounded-lg p-2 transition-all duration-200 ${
                activeIndex === index
                  ? "bg-gray-50 shadow-sm"
                  : "hover:bg-gray-50"
              }`}
              onClick={() => handlePieClick(null, index)}
            >
              <span
                className="h-3 w-3 flex-shrink-0 rounded-full"
                style={{ backgroundColor: COLORS[entry.name] || "#E2E8F0" }}
              />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-800">
                  {entry.name}
                </span>
                <span className="text-xs text-gray-500">
                  {entry.percentage}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
