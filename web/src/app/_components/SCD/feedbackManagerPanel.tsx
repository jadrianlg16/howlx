'use client';

import { api } from "@/trpc/react";
import { useEffect, useState } from "react";
import { SentimentGauge } from "@/app/smartRecom/components/charts/SentimentGauge";
import { SatisfactionHistogram } from "@/app/smartRecom/components/charts/SatisfactionHistogram";
import { SatisfactionScoreBar } from "@/app/smartRecom/components/charts/SatisfactionPhaseBar";
import { StatCard } from "@/app/smartRecom/components/charts/StatCard";
import { PhoneCall, Clock, TimerReset, GripVertical, Calendar, CalendarDays, CalendarRange, Brain, Sparkles, TrendingUp } from "lucide-react";
import { CategoryPieChart } from "@/app/smartRecom/components/charts/CallTypePieChart";
import { TopClientsTable } from "@/app/smartRecom/components/charts/TopClientsTable";
import { Markdown } from '@/app/_components/markdown';
import { LoadingAnimation } from '@/app/_components/loadingAnimation';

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
  const { data: consultantId } = api.user.getConsultantId.useQuery();
  const hasConsultant = typeof consultantId === "number" && consultantId > 0;

  const { data: metrics } = api.feedbackManager.getFeedbackMetrics.useQuery(
    { consultantId: consultantId!, interval: period },
    { enabled: hasConsultant }
  );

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
      }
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

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  const periodOptions: { key: Period; label: string; icon: typeof Calendar; description: string }[] = [
    { key: "dia", label: "Hoy", icon: Calendar, description: "Métricas de hoy" },
    { key: "semana", label: "Esta semana", icon: CalendarDays, description: "Últimos 7 días" },
    { key: "mes", label: "Este mes", icon: CalendarRange, description: "Mes actual" }
  ];

  return (
    // The two panels stack below md, where side by side neither is readable,
    // and the page scrolls as one column.
    <div
      className="flex flex-col md:flex-row px-4 md:px-[5%] pt-4 pb-4 w-full h-auto md:h-[calc(100vh-var(--navbar-height,0px))] overflow-y-auto md:overflow-visible bg-gradient-to-br from-gray-50 via-white to-purple-50/30">
      {/* LEFT PANEL - Resizable */}
      <div
        // Percentage width through a variable: an inline style beats any
        // class, so a breakpoint cannot widen this pane otherwise.
        className="w-full md:w-[var(--left-pane)] p-4 md:p-6 bg-white/60 backdrop-blur-sm md:overflow-y-auto md:border-r border-gray-200/50"
        style={{ '--left-pane': `${leftPanelWidth}%` } as React.CSSProperties}
      >
        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-3 bg-gradient-to-br from-[#B351FF] to-[#9d44e8] rounded-2xl shadow-lg">
              <TrendingUp className="w-7 h-7 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold bg-gradient-to-r from-[#B351FF] to-[#9d44e8] bg-clip-text text-transparent">
                Dashboard de Rendimiento
              </h1>
              <p className="text-gray-600">Resumen de métricas y análisis</p>
            </div>
          </div>
        </div>

        {/* Stats Cards Row */}
        {metrics && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
            <StatCard
              label="Llamadas Totales"
              value={metrics.current.total_calls}
              delta={safeDelta(metrics.current.total_calls, metrics.previous.total_calls)}
              icon={<PhoneCall className="w-4 h-4" />}
              prev={metrics.current.total_calls - metrics.previous.total_calls}
            />
            <StatCard
              label="Duración Promedio"
              value={formatMinutes(metrics.current.avg_duration / 60)}
              delta={safeDelta(metrics.current.avg_duration, metrics.previous.avg_duration)}
              icon={<Clock className="w-4 h-4" />}
              prev={formatMinutes((metrics.current.avg_duration / 60) - (metrics.previous.avg_duration / 60))}
            />
            <StatCard
              label="Duración Total"
              value={formatMinutes(metrics.current.total_duration / 60)}
              delta={safeDelta(metrics.current.total_duration, metrics.previous.total_duration)}
              icon={<TimerReset className="w-4 h-4" />}
              prev={formatMinutes((metrics.current.total_duration / 60)- (metrics.previous.total_duration / 60))}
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
                ? metrics?.deltas?.avg_satisfaction ?? 0
                : null
            }
          />
        </div>

        {/* Charts Grid - Histogram and Pie Chart side by side */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-8 mb-8">
          {/* Satisfaction Histogram */}
          <div className="bg-white/80 backdrop-blur-sm rounded-xl p-4 border border-gray-200/50 shadow-sm">
            <SatisfactionHistogram ratings={metrics?.current?.ratings || []} />
          </div>

          {/* Call Type Distribution */}
          <div className="bg-white/80 backdrop-blur-sm rounded-xl p-4 border border-gray-200/50 shadow-sm">
            <CategoryPieChart
              data={metrics?.current?.calls_by_type ? Object.entries(metrics.current.calls_by_type).map(([name, value]) => ({ name, value })) : []}
              totalCalls={metrics?.current?.total_calls || 0}
            />
          </div>
        </div>

        {/* Sentiment Gauge - Full Width Row */}
        <div className="mb-8 bg-white/80 backdrop-blur-sm rounded-xl p-4 border border-gray-200/50 shadow-sm">
          <SentimentGauge sentiments={{
            positive: metrics?.sentiments?.positive ?? 0,
            neutral: metrics?.sentiments?.neutral ?? 0,
            negative: metrics?.sentiments?.negative ?? 0
          }} />
        </div>

        {/* Top Clients Table - Full Width */}
        <div className="bg-white/80 backdrop-blur-sm rounded-xl p-4 shadow-sm border border-gray-200/50">
          <TopClientsTable data={metrics?.topClients || []} />
        </div>

        {/* Loading State */}
        {!metrics && (
          <div className="flex items-center justify-center h-64">
            <div className="text-center">
              <div className="mb-4">
                <LoadingAnimation alt="Cargando métricas" width={64} />
              </div>
              <p className="text-gray-600 font-medium">Cargando métricas...</p>
            </div>
          </div>
        )}
      </div>

      {/* RESIZER */}
      <div
        className={`hidden md:flex w-1 bg-gray-300/50 hover:bg-[#B351FF] cursor-col-resize items-center justify-center transition-all duration-200 ${
          isDragging ? 'bg-[#B351FF]' : ''
        }`}
        onMouseDown={handleMouseDown}
      >
        <GripVertical className="w-3 h-3 text-gray-600" />
      </div>

      {/* RIGHT PANEL - Modern Design */}
      <div
        className="w-full md:w-[var(--right-pane)] mt-4 md:mt-0 rounded-xl md:rounded-none overflow-hidden bg-white/80 backdrop-blur-sm"
        style={{ '--right-pane': `${100 - leftPanelWidth}%` } as React.CSSProperties}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-[#B351FF] to-[#9d44e8] text-white">
          <div className="flex items-center gap-3">
            <Calendar className="w-6 h-6" />
            <div>
              <h2 className="text-xl font-semibold">Control Panel</h2>
              <p className="text-purple-100 text-sm">Configuración y análisis inteligente</p>
            </div>
          </div>
        </div>

        <div className="p-6 h-full overflow-y-auto">
          {/* Interval Selection */}
          <div className="mb-8">
            <h3 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-[#B351FF]" />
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
                    className={`p-4 rounded-xl border-2 transition-all duration-200 text-left hover:scale-[1.02] ${
                      isSelected
                        ? 'border-[#B351FF] bg-gradient-to-r from-[#B351FF]/10 to-purple-100/50 shadow-lg'
                        : 'border-gray-200 bg-white/60 hover:border-[#B351FF]/50 hover:bg-[#B351FF]/5'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                        isSelected
                          ? 'bg-[#B351FF] text-white'
                          : 'bg-gray-100 text-gray-600'
                      }`}>
                        <IconComponent className="w-5 h-5" />
                      </div>
                      <div className="flex-1">
                        <p className={`font-semibold ${
                          isSelected ? 'text-[#B351FF]' : 'text-gray-800'
                        }`}>
                          {option.label}
                        </p>
                        <p className="text-sm text-gray-500">{option.description}</p>
                      </div>
                      {isSelected && (
                        <div className="w-3 h-3 bg-[#B351FF] rounded-full animate-pulse" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* AI Summary Section */}
          <div className="flex-1 bg-white/80 backdrop-blur-sm rounded-2xl border border-gray-200/50 shadow-sm overflow-hidden">
            {/* AI Summary Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-purple-50 to-purple-100/50 border-b border-gray-200/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-gradient-to-br from-[#B351FF] to-[#9d44e8] rounded-xl flex items-center justify-center">
                  <Brain className="w-5 h-5 text-white" />
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-semibold text-gray-800">Resumen Inteligente</h3>
                  <p className="text-sm text-gray-600">Análisis generado por IA</p>
                </div>
                {summaryMutation.isPending && (
                  <LoadingAnimation alt="Generando resumen" width={24} />
                )}
              </div>
            </div>

            {/* AI Summary Content */}
            <div className="p-6">
              {summaryError && !summaryMutation.isPending ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-6">
                  <h4 className="text-base font-semibold text-red-800 mb-1">
                    No se pudo generar el resumen
                  </h4>
                  <p className="text-sm text-red-700 mb-4">{summaryError}</p>
                  <button
                    onClick={() => {
                      if (!metrics) return;
                      setSummaryError(null);
                      summaryMutation.mutate(
                        { metrics, interval: period },
                        {
                          onSuccess: (res) => setAiSummary(res.summary),
                          onError: (err) => setSummaryError(err.message),
                        }
                      );
                    }}
                    className="px-4 py-2 text-sm rounded-lg bg-[#B351FF] text-white hover:bg-[#9d44e8] transition-colors"
                  >
                    Reintentar
                  </button>
                </div>
              ) : (summaryMutation.isPending || !aiSummary) ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <div className="mb-6">
                    <LoadingAnimation alt="Generando el análisis" />
                  </div>
                  <div className="text-center">
                    <h4 className="text-lg font-semibold text-gray-900 mb-2">Generando análisis</h4>
                    <p className="text-gray-600 mb-1">
                      Procesando métricas del{" "}
                      {period === "dia" ? "día" : period === "semana" ? "semana" : "mes"}
                    </p>
                    <p className="text-gray-400 text-sm">
                      La IA está analizando los datos para generar insights personalizados
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 mb-4">
                    <Sparkles className="w-5 h-5 text-[#B351FF]" />
                    <span className="text-sm font-medium text-[#B351FF]">
                      Análisis completado
                    </span>
                    <div className="flex-1 h-px bg-gradient-to-r from-[#B351FF]/20 to-transparent"></div>
                  </div>

                  <div className="bg-gradient-to-br from-gray-50 to-white rounded-xl p-6 border border-gray-100">
                    <Markdown className="text-gray-700">{aiSummary}</Markdown>
                  </div>

                  <div className="pt-4 border-t border-gray-200/50">
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
                        <span>Última actualización: {new Date().toLocaleTimeString()}</span>
                      </div>
                      <span className="bg-[#B351FF]/10 text-[#B351FF] px-2 py-1 rounded-full text-xs">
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