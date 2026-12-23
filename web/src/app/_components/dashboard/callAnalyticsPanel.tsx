"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CallLogEntry } from "@/app/utils/types/callLogTypes";
import { CategoryPieChart } from "@/app/smartRecom/components/charts/CallTypePieChart";
import { SatisfactionHistogram } from "@/app/smartRecom/components/charts/SatisfactionHistogram";
import { SentimentGauge } from "@/app/smartRecom/components/charts/SentimentGauge";
import { formatDurationFromSeconds, parseCallDate } from "@/app/utils/dates";

/**
 * The Dashboard's "Análisis" tab.
 *
 * What used to be here was a 700px iframe pointing at a hardcoded Looker
 * Studio report belonging to the original team, bound to a data source that
 * was retired with their cloud deployment. It rendered six "Error de
 * configuración del conjunto de datos" blocks under eight empty panel titles,
 * and nothing a local user did could change a pixel of it — while being the
 * entire page for every non-administrator.
 *
 * This reads the same role-scoped rows /api/callLogs already serves and draws
 * them with the chart components the Feedback Manager already uses.
 */

const RANGES = [
  { key: "30", label: "Últimos 30 días", days: 30 },
  { key: "90", label: "Últimos 90 días", days: 90 },
  { key: "all", label: "Todo el histórico", days: null },
] as const;

type RangeKey = (typeof RANGES)[number]["key"];

const ALL_COMPANIES = "";

interface CompanyRow {
  company: string;
  calls: number;
  avgSatisfaction: number | null;
  avgSeconds: number;
  positive: number;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export default function CallAnalyticsPanel() {
  const [logs, setLogs] = useState<CallLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>("30");
  const [company, setCompany] = useState<string>(ALL_COMPANIES);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/callLogs")
      .then(async (res) => {
        if (!res.ok)
          throw new Error(
            `No se pudieron cargar las llamadas (HTTP ${res.status})`,
          );
        return (await res.json()) as CallLogEntry[];
      })
      .then((data) => {
        if (!cancelled) setLogs(data);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const companies = useMemo(() => {
    const names = new Set(
      (logs ?? []).map((l) => l.clientCompany).filter(Boolean),
    );
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const filtered = useMemo(() => {
    if (!logs) return [];
    const days = RANGES.find((r) => r.key === range)?.days ?? null;
    const cutoff =
      days === null
        ? null
        : new Date(startOfDay(new Date()).getTime() - (days - 1) * 86_400_000);

    return logs.filter((log) => {
      if (company !== ALL_COMPANIES && log.clientCompany !== company)
        return false;
      if (cutoff === null) return true;
      const date = parseCallDate(log.callDate);
      return date !== null && date >= cutoff;
    });
  }, [logs, range, company]);

  const summary = useMemo(() => {
    const satisfactions = filtered
      .map((l) => l.satisfaction)
      .filter((s): s is number => typeof s === "number");

    return {
      calls: filtered.length,
      avgSatisfaction: mean(satisfactions),
      satisfactions,
      avgSeconds: Math.round(
        mean(filtered.map((l) => Number(l.time) || 0)) ?? 0,
      ),
      totalSeconds: filtered.reduce((sum, l) => sum + (Number(l.time) || 0), 0),
      positive: filtered.filter((l) => l.rating === "Positive").length,
    };
  }, [filtered]);

  /** One point per day, oldest first. Skipped entirely for the all-time view. */
  const series = useMemo(() => {
    const days = RANGES.find((r) => r.key === range)?.days;
    if (!days) return [];

    const today = startOfDay(new Date());
    const counts = new Array<number>(days).fill(0);

    for (const log of filtered) {
      const date = parseCallDate(log.callDate);
      if (!date) continue;
      const age = Math.round(
        (today.getTime() - startOfDay(date).getTime()) / 86_400_000,
      );
      if (age < 0 || age >= days) continue;
      counts[days - 1 - age] = (counts[days - 1 - age] ?? 0) + 1;
    }

    return counts.map((value, i) => {
      const date = new Date(today.getTime() - (days - 1 - i) * 86_400_000);
      return {
        label: date.toLocaleDateString(undefined, {
          day: "2-digit",
          month: "short",
        }),
        llamadas: value,
      };
    });
  }, [filtered, range]);

  const byCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const log of filtered) {
      const key = log.category || "Other";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].map(([name, value]) => ({ name, value }));
  }, [filtered]);

  const sentiments = useMemo(() => {
    const tally = { positive: 0, neutral: 0, negative: 0 };
    for (const log of filtered) {
      const value = (log.sentiment ?? "").toLowerCase();
      if (value.startsWith("pos")) tally.positive += 1;
      else if (value.startsWith("neg")) tally.negative += 1;
      else tally.neutral += 1;
    }
    return tally;
  }, [filtered]);

  const byCompany = useMemo<CompanyRow[]>(() => {
    const groups = new Map<string, CallLogEntry[]>();
    for (const log of filtered) {
      const key = log.clientCompany || "Sin empresa";
      groups.set(key, [...(groups.get(key) ?? []), log]);
    }

    return [...groups]
      .map(([name, rows]) => ({
        company: name,
        calls: rows.length,
        avgSatisfaction: mean(
          rows
            .map((r) => r.satisfaction)
            .filter((s): s is number => typeof s === "number"),
        ),
        avgSeconds: Math.round(mean(rows.map((r) => Number(r.time) || 0)) ?? 0),
        positive: rows.filter((r) => r.rating === "Positive").length,
      }))
      .sort((a, b) => b.calls - a.calls);
  }, [filtered]);

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-8 text-center">
        <p className="font-medium text-red-800">
          No se pudo cargar el análisis
        </p>
        <p className="mt-1 text-sm text-red-700">{error}</p>
      </div>
    );
  }

  if (!logs) {
    return (
      <div className="p-10 text-center text-gray-500">Cargando análisis…</div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-gray-800">
            Análisis de llamadas
          </h2>
          <p className="text-sm text-gray-500">
            Calculado sobre tus llamadas registradas — sin fuentes externas.
          </p>
        </div>

        <div className="flex max-w-full flex-wrap gap-2 md:flex-nowrap">
          <select
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            className="max-w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value={ALL_COMPANIES}>Todas las empresas</option>
            {companies.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={range}
            onChange={(e) => setRange(e.target.value as RangeKey)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            {RANGES.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {summary.calls === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-10 text-center">
          <p className="font-medium text-gray-700">
            No hay llamadas en este periodo
          </p>
          <p className="mt-1 text-sm text-gray-500">
            Amplía el rango o quita el filtro de empresa.
          </p>
        </div>
      ) : (
        <>
          {/* Headline numbers */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <StatTile label="Llamadas" value={summary.calls.toString()} />
            <StatTile
              label="Satisfacción promedio"
              value={
                summary.avgSatisfaction === null
                  ? "—"
                  : `${summary.avgSatisfaction.toFixed(1)} / 10`
              }
            />
            <StatTile
              label="Duración promedio"
              value={formatDurationFromSeconds(summary.avgSeconds)}
            />
            <StatTile
              label="Positivas"
              value={`${Math.round((summary.positive / summary.calls) * 100)}%`}
              hint={`${summary.positive} de ${summary.calls}`}
            />
          </div>

          {/* Volume over time */}
          {series.length > 0 && (
            <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
              <h3 className="mb-4 text-lg font-semibold text-gray-800">
                Volumen de llamadas
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={series}
                    margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="volumeGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#B351FF"
                          stopOpacity={0.7}
                        />
                        <stop
                          offset="95%"
                          stopColor="#B351FF"
                          stopOpacity={0.05}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#F3F4F6" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#9CA3AF" }}
                      axisLine={false}
                      tickLine={false}
                      interval="preserveStartEnd"
                      minTickGap={24}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "#9CA3AF" }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="llamadas"
                      stroke="#B351FF"
                      strokeWidth={2}
                      fill="url(#volumeGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Distributions */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SatisfactionHistogram ratings={summary.satisfactions} />
            <CategoryPieChart data={byCategory} totalCalls={summary.calls} />
          </div>

          <SentimentGauge sentiments={sentiments} />

          {/* Per-company breakdown — what the retired Looker report was titled */}
          <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
            <h3 className="mb-4 text-lg font-semibold text-gray-800">
              Información por empresa
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left text-gray-500">
                    <th className="py-2 pr-4 font-medium">Empresa</th>
                    <th className="py-2 pr-4 font-medium">Llamadas</th>
                    <th className="py-2 pr-4 font-medium">Satisfacción</th>
                    <th className="py-2 pr-4 font-medium">Duración prom.</th>
                    <th className="py-2 font-medium">Positivas</th>
                  </tr>
                </thead>
                <tbody>
                  {byCompany.map((row) => (
                    <tr
                      key={row.company}
                      className="border-b border-gray-50 last:border-0"
                    >
                      <td className="py-2 pr-4 text-gray-800">{row.company}</td>
                      <td className="py-2 pr-4 text-gray-600">{row.calls}</td>
                      <td className="py-2 pr-4 text-gray-600">
                        {row.avgSatisfaction === null
                          ? "—"
                          : `${row.avgSatisfaction.toFixed(1)} / 10`}
                      </td>
                      <td className="py-2 pr-4 text-gray-600">
                        {formatDurationFromSeconds(row.avgSeconds)}
                      </td>
                      <td className="py-2 text-gray-600">
                        {row.positive} / {row.calls}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-gray-400">{label}</p>
      <p className="mt-1 text-3xl font-bold text-gray-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
