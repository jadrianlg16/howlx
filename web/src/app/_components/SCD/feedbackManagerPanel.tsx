"use client";

import { api } from "@/trpc/react";
import { useEffect, useState } from "react";
import { SentimentGauge } from "@/app/smartRecom/components/charts/SentimentGauge";
import { SatisfactionHistogram } from "@/app/smartRecom/components/charts/SatisfactionHistogram";
import { SatisfactionScoreBar } from "@/app/smartRecom/components/charts/SatisfactionPhaseBar";
import { StatCard } from "@/app/smartRecom/components/charts/StatCard";
import {
  PhoneCall,
  Clock,
  TimerReset,
  GripVertical,
  Calendar,
  CalendarDays,
  CalendarRange,
  Brain,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { CategoryPieChart } from "@/app/smartRecom/components/charts/CallTypePieChart";
import { TopClientsTable } from "@/app/smartRecom/components/charts/TopClientsTable";
import { Markdown } from "@/app/_components/markdown";
import { LoadingAnimation } from "@/app/_components/loadingAnimation";

type Period = "dia" | "semana" | "mes";

function safeDelta(current: number, previous: number): number | undefined {
  if (!previous || previous === 0) return undefined;
  return ((current - previous) / previous) * 100;
}

function formatMinutes(value: number): string {
  if (value >= 60) {
    return (value / 60).toFixed(1) + " h";
  }
  return value.toFixed(1) + " min";
}

/**
 * Feedback Manager: the signed-in consultant's metrics for a period, compared
 * with the period before, and a coaching summary written by the model from
 * those metrics.
 */
export default function FeedbackManagerPanel() {
  const [period, setPeriod] = useState<Period>("dia");
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [leftPanelWidth, setLeftPanelWidth] = useState(60); // percentage
  const [isDragging, setIsDragging] = useState(false);
  // The caller's own consultant id. The server checks access to it regardless.
  const {
    data: consultantId,
    error: consultantError,
    refetch: refetchConsultant,
  } = api.user.getConsultantId.useQuery();
  const hasConsultant = typeof consultantId === "number" && consultantId > 0;

  const {
    data: metrics,
    error: metricsError,
    refetch: refetchMetrics,
  } = api.feedbackManager.getFeedbackMetrics.useQuery(
    { consultantId: consultantId!, interval: period },
    { enabled: hasConsultant },
  );

  // Either request can be the one that failed, and each leaves the panel with
  // no metrics. An account with no consultant row never asks for them at all.
  // All three used to look like a slow load that never ended.
  const consultantUnknown = consultantId === undefined;
  const loadError = metrics
    ? null
    : consultantUnknown
      ? consultantError
      : metricsError;
  const notActivated = !consultantUnknown && !hasConsultant;
  const metricsUnavailable = loadError !== null || notActivated;

  const summaryMutation = api.feedbackManager.generateAISummary.useMutation();
  // `mutate` is stable across renders; the mutation object itself is not, so
  // depending on it would re-run the effect on every state change.
  const { mutate: generateSummary } = summaryMutation;

  // One summary per set of metrics. React Query keeps the same `metrics`
  // reference while the data is unchanged, so a background refetch that
  // returns the same numbers does not pay for another model call.
  useEffect(() => {
    if (!metrics) return;

    generateSummary(
      { metrics, interval: period },
      {
        onSuccess: (res) => {
          setSummaryError(null);
          setAiSummary(res.summary);
        },
        // Shown as an error with a retry button, so a failed summary does not
        // look like a slow one.
        onError: (err) => {
          console.error("Feedback Manager summary failed:", err);
          setAiSummary(null);
          setSummaryError(err.message);
        },
      },
    );
  }, [metrics, period, generateSummary]);

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    e.preventDefault();
  };

  // Listeners live on the document while a drag is in progress, so the pane
  // keeps resizing when the pointer leaves the narrow handle.
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = (e.clientX / window.innerWidth) * 100;
      if (newWidth >= 30 && newWidth <= 80) {
        setLeftPanelWidth(newWidth);
      }
    };
    const handleMouseUp = () => setIsDragging(false);

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging]);

  const periodOptions: {
    key: Period;
    label: string;
    icon: typeof Calendar;
    description: string;
  }[] = [
    {
      key: "dia",
      label: "Hoy",
      icon: Calendar,
      description: "Métricas de hoy",
    },
    {
      key: "semana",
      label: "Esta semana",
      icon: CalendarDays,
      description: "Últimos 7 días",
    },
    {
      key: "mes",
      label: "Este mes",
      icon: CalendarRange,
      description: "Mes actual",
    },
  ];

  return (
    // The two panels stack below md, where side by side neither is readable,
    // and the page scrolls as one column.
    <div className="flex h-auto w-full flex-col overflow-y-auto bg-gradient-to-br from-gray-50 via-white to-purple-50/30 px-4 pb-4 pt-4 md:h-[calc(100vh-var(--navbar-height,0px))] md:flex-row md:overflow-visible md:px-[5%]">
      {/* LEFT PANEL - Resizable */}
      <div
        // Percentage width through a variable: an inline style beats any
        // class, so a breakpoint cannot widen this pane otherwise.
        className="w-full border-gray-200/50 bg-white/60 p-4 backdrop-blur-sm md:w-[var(--left-pane)] md:overflow-y-auto md:border-r md:p-6"
        style={{ "--left-pane": `${leftPanelWidth}%` } as React.CSSProperties}
      >
        {/* Header */}
        <div className="mb-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#B351FF] to-[#9d44e8] p-3 shadow-lg">
              <TrendingUp className="h-7 w-7 text-white" />
            </div>
            <div>
              <h1 className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] bg-clip-text text-2xl font-bold text-transparent">
                Dashboard de Rendimiento
              </h1>
              <p className="text-gray-600">Resumen de métricas y análisis</p>
            </div>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-6"
          >
            <h4 className="mb-1 text-base font-semibold text-red-800">
              No se pudieron cargar las métricas
            </h4>
            <p className="mb-4 text-sm text-red-700">{loadError.message}</p>
            <button
              onClick={() =>
                void (consultantUnknown
                  ? refetchConsultant()
                  : refetchMetrics())
              }
              className="rounded-lg bg-[#B351FF] px-4 py-2 text-sm text-white transition-colors hover:bg-[#9d44e8]"
            >
              Reintentar
            </button>
          </div>
        )}
        {notActivated && (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 text-center">
            <p className="mb-1 font-medium text-gray-800">
              Tu cuenta todavía no está activada
            </p>
            <p className="text-sm text-gray-500">
              Un administrador tiene que asignarte un rol de consultor antes de
              que haya métricas que mostrar.
            </p>
          </div>
        )}

        {/* Nothing below without metrics to come: the charts draw missing
            numbers as zeros, which next to an error read as real ones. */}
        {!metricsUnavailable && (
          <>
            {/* Stats Cards Row */}
            {metrics && (
              <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                <StatCard
                  label="Llamadas Totales"
                  value={metrics.current.total_calls}
                  delta={safeDelta(
                    metrics.current.total_calls,
                    metrics.previous.total_calls,
                  )}
                  icon={<PhoneCall className="h-4 w-4" />}
                  prev={
                    metrics.current.total_calls - metrics.previous.total_calls
                  }
                />
                <StatCard
                  label="Duración Promedio"
                  value={formatMinutes(metrics.current.avg_duration / 60)}
                  delta={safeDelta(
                    metrics.current.avg_duration,
                    metrics.previous.avg_duration,
                  )}
                  icon={<Clock className="h-4 w-4" />}
                  prev={formatMinutes(
                    metrics.current.avg_duration / 60 -
                      metrics.previous.avg_duration / 60,
                  )}
                />
                <StatCard
                  label="Duración Total"
                  value={formatMinutes(metrics.current.total_duration / 60)}
                  delta={safeDelta(
                    metrics.current.total_duration,
                    metrics.previous.total_duration,
                  )}
                  icon={<TimerReset className="h-4 w-4" />}
                  prev={formatMinutes(
                    metrics.current.total_duration / 60 -
                      metrics.previous.total_duration / 60,
                  )}
                />
              </div>
            )}

            {/* Satisfaction Score Bar - Full Width Row */}
            <div className="mb-8">
              {/* No delta when the previous period had no calls to compare with. */}
              <SatisfactionScoreBar
                avgSatisfaction={metrics?.current?.avg_satisfaction ?? 0}
                delta={
                  (metrics?.previous?.total_calls ?? 0) > 0
                    ? (metrics?.deltas?.avg_satisfaction ?? 0)
                    : null
                }
              />
            </div>

            {/* Charts Grid - Histogram and Pie Chart side by side */}
            <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-8">
              {/* Satisfaction Histogram */}
              <div className="rounded-xl border border-gray-200/50 bg-white/80 p-4 shadow-sm backdrop-blur-sm">
                <SatisfactionHistogram
                  ratings={metrics?.current?.ratings || []}
                />
              </div>

              {/* Call Type Distribution */}
              <div className="rounded-xl border border-gray-200/50 bg-white/80 p-4 shadow-sm backdrop-blur-sm">
                <CategoryPieChart
                  data={
                    metrics?.current?.calls_by_type
                      ? Object.entries(metrics.current.calls_by_type).map(
                          ([name, value]) => ({ name, value }),
                        )
                      : []
                  }
                  totalCalls={metrics?.current?.total_calls || 0}
                />
              </div>
            </div>

            {/* Sentiment Gauge - Full Width Row */}
            <div className="mb-8 rounded-xl border border-gray-200/50 bg-white/80 p-4 shadow-sm backdrop-blur-sm">
              <SentimentGauge
                sentiments={{
                  positive: metrics?.sentiments?.positive ?? 0,
                  neutral: metrics?.sentiments?.neutral ?? 0,
                  negative: metrics?.sentiments?.negative ?? 0,
                }}
              />
            </div>

            {/* Top Clients Table - Full Width */}
            <div className="rounded-xl border border-gray-200/50 bg-white/80 p-4 shadow-sm backdrop-blur-sm">
              <TopClientsTable data={metrics?.topClients || []} />
            </div>

            {/* Loading State */}
            {!metrics && (
              <div className="flex h-64 items-center justify-center">
                <div className="text-center">
                  <div className="mb-4">
                    <LoadingAnimation alt="Cargando métricas" width={64} />
                  </div>
                  <p className="font-medium text-gray-600">
                    Cargando métricas...
                  </p>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* RESIZER */}
      <div
        className={`hidden w-1 cursor-col-resize items-center justify-center bg-gray-300/50 transition-all duration-200 hover:bg-[#B351FF] md:flex ${
          isDragging ? "bg-[#B351FF]" : ""
        }`}
        onMouseDown={handleMouseDown}
      >
        <GripVertical className="h-3 w-3 text-gray-600" />
      </div>

      {/* RIGHT PANEL - Modern Design */}
      <div
        className="mt-4 w-full overflow-hidden rounded-xl bg-white/80 backdrop-blur-sm md:mt-0 md:w-[var(--right-pane)] md:rounded-none"
        style={
          { "--right-pane": `${100 - leftPanelWidth}%` } as React.CSSProperties
        }
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] px-6 py-5 text-white">
          <div className="flex items-center gap-3">
            <Calendar className="h-6 w-6" />
            <div>
              <h2 className="text-xl font-semibold">Panel de control</h2>
              <p className="text-sm text-purple-100">
                Configuración y análisis inteligente
              </p>
            </div>
          </div>
        </div>

        <div className="h-full overflow-y-auto p-6">
          {/* Interval Selection */}
          <div className="mb-8">
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
              <CalendarDays className="h-5 w-5 text-[#B351FF]" />
              Período de Análisis
            </h3>

            <div className="grid grid-cols-3 gap-4">
              {periodOptions.map((option) => {
                const IconComponent = option.icon;
                const isSelected = period === option.key;

                return (
                  <button
                    key={option.key}
                    onClick={() => setPeriod(option.key)}
                    className={`rounded-xl border-2 p-4 text-left transition-all duration-200 hover:scale-[1.02] ${
                      isSelected
                        ? "border-[#B351FF] bg-gradient-to-r from-[#B351FF]/10 to-purple-100/50 shadow-lg"
                        : "border-gray-200 bg-white/60 hover:border-[#B351FF]/50 hover:bg-[#B351FF]/5"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                          isSelected
                            ? "bg-[#B351FF] text-white"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        <IconComponent className="h-5 w-5" />
                      </div>
                      <div className="flex-1">
                        <p
                          className={`font-semibold ${
                            isSelected ? "text-[#B351FF]" : "text-gray-800"
                          }`}
                        >
                          {option.label}
                        </p>
                        <p className="text-sm text-gray-500">
                          {option.description}
                        </p>
                      </div>
                      {isSelected && (
                        <div className="h-3 w-3 animate-pulse rounded-full bg-[#B351FF]" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* AI Summary Section */}
          <div className="flex-1 overflow-hidden rounded-2xl border border-gray-200/50 bg-white/80 shadow-sm backdrop-blur-sm">
            {/* AI Summary Header */}
            <div className="border-b border-gray-200/50 bg-gradient-to-r from-purple-50 to-purple-100/50 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#B351FF] to-[#9d44e8]">
                  <Brain className="h-5 w-5 text-white" />
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-semibold text-gray-800">
                    Resumen Inteligente
                  </h3>
                  <p className="text-sm text-gray-600">
                    Análisis generado por IA
                  </p>
                </div>
                {summaryMutation.isPending && (
                  <LoadingAnimation alt="Generando resumen" width={24} />
                )}
              </div>
            </div>

            {/* AI Summary Content */}
            <div className="p-6">
              {metricsUnavailable ? (
                <p className="py-12 text-center text-gray-500">
                  El resumen se escribe a partir de las métricas, y no hay
                  métricas para este período.
                </p>
              ) : summaryError && !summaryMutation.isPending ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-6">
                  <h4 className="mb-1 text-base font-semibold text-red-800">
                    No se pudo generar el resumen
                  </h4>
                  <p className="mb-4 text-sm text-red-700">{summaryError}</p>
                  <button
                    onClick={() => {
                      if (!metrics) return;
                      setSummaryError(null);
                      summaryMutation.mutate(
                        { metrics, interval: period },
                        {
                          onSuccess: (res) => setAiSummary(res.summary),
                          onError: (err) => setSummaryError(err.message),
                        },
                      );
                    }}
                    className="rounded-lg bg-[#B351FF] px-4 py-2 text-sm text-white transition-colors hover:bg-[#9d44e8]"
                  >
                    Reintentar
                  </button>
                </div>
              ) : summaryMutation.isPending || !aiSummary ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <div className="mb-6">
                    <LoadingAnimation alt="Generando el análisis" />
                  </div>
                  <div className="text-center">
                    <h4 className="mb-2 text-lg font-semibold text-gray-900">
                      Generando análisis
                    </h4>
                    <p className="mb-1 text-gray-600">
                      Procesando métricas del{" "}
                      {period === "dia"
                        ? "día"
                        : period === "semana"
                          ? "semana"
                          : "mes"}
                    </p>
                    <p className="text-sm text-gray-400">
                      La IA está analizando los datos para generar insights
                      personalizados
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="mb-4 flex items-center gap-2">
                    <Sparkles className="h-5 w-5 text-[#B351FF]" />
                    <span className="text-sm font-medium text-[#B351FF]">
                      Análisis completado
                    </span>
                    <div className="h-px flex-1 bg-gradient-to-r from-[#B351FF]/20 to-transparent"></div>
                  </div>

                  <div className="rounded-xl border border-gray-100 bg-gradient-to-br from-gray-50 to-white p-6">
                    <Markdown className="text-gray-700">{aiSummary}</Markdown>
                  </div>

                  <div className="border-t border-gray-200/50 pt-4">
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-2 animate-pulse rounded-full bg-green-400" />
                        <span>
                          Última actualización:{" "}
                          {new Date().toLocaleTimeString()}
                        </span>
                      </div>
                      <span className="rounded-full bg-[#B351FF]/10 px-2 py-1 text-xs text-[#B351FF]">
                        IA Generado
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
