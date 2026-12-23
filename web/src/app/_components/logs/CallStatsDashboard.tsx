"use client";
import React, { useState, useEffect } from "react";
import StatsCard from "./statsCard";
import type { TrendData } from "@/app/utils/types/logs";
import type { CallLogEntry } from "@/app/utils/types/callLogTypes";
import { formatDurationFromSeconds, parseCallDate } from "@/app/utils/dates";

/**
 * The three cards above the call log.
 *
 * They used to mix two real numbers with three inventions: the sparklines were
 * `Math.random()` regenerated on every mount, the "-9.4% / -8.2% / +4.5% From
 * last month" badges were hardcoded constants identical for every user, and
 * the Average Time card divided seconds as if they were minutes and read
 * "308:40" — a claimed five-hour average call.
 *
 * Everything here is now derived from the rows `/api/callLogs` already
 * returns, which are role-scoped server-side. The cards report a 30-day
 * window against the 30 days before it; when there is no prior period to
 * compare against they say so instead of printing a delta.
 */

const WINDOW_DAYS = 30;

interface Bucket {
  calls: number;
  totalSeconds: number;
  positive: number;
}

interface PeriodTotals {
  calls: number;
  avgSeconds: number;
  positive: number;
}

/** Local midnight, so day bucketing matches what the user sees in the table. */
function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function totalsOf(buckets: Bucket[]): PeriodTotals {
  const calls = buckets.reduce((sum, b) => sum + b.calls, 0);
  const seconds = buckets.reduce((sum, b) => sum + b.totalSeconds, 0);
  return {
    calls,
    avgSeconds: calls ? Math.round(seconds / calls) : 0,
    positive: buckets.reduce((sum, b) => sum + b.positive, 0),
  };
}

/**
 * Percentage change, or null when the previous period holds nothing to
 * compare against — a "+100%" against zero is noise dressed up as a trend.
 */
function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const CallStatsDashboard: React.FC = () => {
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  /** 404 from /api/callLogs means "no consultant row", not a failure. */
  const [unprovisioned, setUnprovisioned] = useState(false);

  const [clientCallsData, setClientCallsData] = useState<TrendData[]>([]);
  const [avgTimeData, setAvgTimeData] = useState<TrendData[]>([]);
  const [positiveCallsData, setPositiveCallsData] = useState<TrendData[]>([]);

  const [current, setCurrent] = useState<PeriodTotals>({
    calls: 0,
    avgSeconds: 0,
    positive: 0,
  });
  const [previous, setPrevious] = useState<PeriodTotals>({
    calls: 0,
    avgSeconds: 0,
    positive: 0,
  });

  useEffect(() => {
    const fetchCallLogs = async () => {
      try {
        setIsLoading(true);
        const response = await fetch("/api/callLogs");

        if (response.status === 404) {
          // The account exists but no administrator has linked it to a
          // consultant yet. The table below explains that; a red "Error:"
          // banner above it just adds noise.
          setUnprovisioned(true);
          return;
        }

        if (!response.ok) {
          throw new Error("No se pudieron cargar las estadísticas");
        }

        processData((await response.json()) as CallLogEntry[]);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error desconocido");
      } finally {
        setIsLoading(false);
      }
    };

    const processData = (data: CallLogEntry[]) => {
      const today = startOfDay(new Date());
      const empty = (): Bucket => ({ calls: 0, totalSeconds: 0, positive: 0 });

      // Index 0 is the oldest day of the previous window, so the two periods
      // are one contiguous array and the current window is its tail.
      const buckets: Bucket[] = Array.from({ length: WINDOW_DAYS * 2 }, empty);

      for (const log of data) {
        const date = parseCallDate(log.callDate);
        if (!date) continue;

        // 0 = today, 1 = yesterday, …
        const age = daysBetween(startOfDay(date), today);
        if (age < 0 || age >= WINDOW_DAYS * 2) continue;

        const bucket = buckets[WINDOW_DAYS * 2 - 1 - age];
        if (!bucket) continue;

        bucket.calls += 1;
        bucket.totalSeconds += Number(log.time) || 0;
        if (log.rating === "Positive") bucket.positive += 1;
      }

      const previousBuckets = buckets.slice(0, WINDOW_DAYS);
      const currentBuckets = buckets.slice(WINDOW_DAYS);

      setCurrent(totalsOf(currentBuckets));
      setPrevious(totalsOf(previousBuckets));

      setClientCallsData(
        currentBuckets.map((b, i) => ({ day: i + 1, value: b.calls })),
      );
      setAvgTimeData(
        currentBuckets.map((b, i) => ({
          day: i + 1,
          // Minutes, so the sparkline's shape is readable next to a mm:ss value.
          value: b.calls
            ? Math.round((b.totalSeconds / b.calls / 60) * 10) / 10
            : 0,
        })),
      );
      setPositiveCallsData(
        currentBuckets.map((b, i) => ({ day: i + 1, value: b.positive })),
      );
    };

    void fetchCallLogs();
  }, []);

  if (isLoading) {
    return (
      <div className="w-full p-10 text-center">Cargando estadísticas...</div>
    );
  }

  if (unprovisioned) {
    return null;
  }

  if (error) {
    return (
      <div className="w-full p-10 text-center text-red-500">Error: {error}</div>
    );
  }

  const subtitle = `Últimos ${WINDOW_DAYS} días`;

  return (
    // gap-20 between three cards is 160px of dead space that a phone does
    // not have, and w-5/6 leaves the column narrower than the content.
    <div className="mb-0 grid w-full grid-cols-1 gap-4 md:w-5/6 md:grid-cols-3 md:gap-20">
      <StatsCard
        title="Llamadas"
        subtitle={subtitle}
        value={current.calls}
        percentChange={percentChange(current.calls, previous.calls)}
        data={clientCallsData}
        areaColor="#6ee7b7"
        gradientStart="#6ee7b7"
        gradientEnd="#d1fae5"
      />

      <StatsCard
        title="Duración media"
        subtitle={subtitle}
        value={formatDurationFromSeconds(current.avgSeconds)}
        percentChange={percentChange(current.avgSeconds, previous.avgSeconds)}
        data={avgTimeData}
        areaColor="#f87171"
        gradientStart="#f87171"
        gradientEnd="#fee2e2"
      />

      <StatsCard
        title="Positivas"
        subtitle={subtitle}
        value={current.positive}
        percentChange={percentChange(current.positive, previous.positive)}
        data={positiveCallsData}
        areaColor="#fbbf24"
        gradientStart="#fbbf24"
        gradientEnd="#fef3c7"
      />
    </div>
  );
};

export default CallStatsDashboard;
