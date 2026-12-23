import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "react-hot-toast";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";

import NavBar from "@/app/_components/nav/navBar";
import LandingSection from "@/app/_components/landing/landingSection";
import MainPage from "@/app/(pages)/main/page";
import { resetAnalyses } from "@/app/_components/main/analysisStore";
import { usePathname } from "./stubs/next-navigation";

import { AnalysisTheatre } from "./AnalysisTheatre";
import { clearLatestRun } from "./analysisClock";
import { buildTour } from "./tour";
import { cancel, hideCursor, newSignal } from "./tourCursor";
import poster from "./assets/owl-poster.webp";

// The chart library is a third of the build, and the first screen needs none of it.
const loadDashboard = () => import("@/app/_components/dashboard/dashboardClientView");
const DashboardView = lazy(loadDashboard);

/**
 * The demo shell.
 *
 * Everything inside the frame is the product: the navigation bar, the landing
 * page, the workspace and the dashboard are imported from the application
 * source, not rebuilt. What this file adds is the part a visitor needs and a signed-in
 * consultant does not — a caption explaining what is happening, transport
 * controls, a pointer that shows what the tour is clicking, a picture of the
 * server's work during the wait, and a standing label saying this is sample
 * data with nothing running behind it.
 */
export function DemoApp() {
  const path = usePathname();
  const onLanding = path === "/";
  const onDashboard = path === "/dashboard";

  /** Bumped to remount the workspace and navbar, which is how the tour starts over. */
  const [runKey, setRunKey] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  /**
   * Bumped every time a step is entered — including re-entering the same
   * index on a replay — so the timer and the progress bar know a fresh step
   * began even when the index did not change.
   */
  const [entry, setEntry] = useState(0);
  const [playing, setPlaying] = useState(true);
  /** True once the visitor has touched anything themselves. */
  const [tookOver, setTookOver] = useState(false);

  const shellRef = useRef<HTMLDivElement>(null);
  const navWrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** The entry whose run has already fired, so pausing never repeats it. */
  const lastRun = useRef<number | null>(null);
  /** Time already spent on the current entry, so a resume finishes it rather than restarting it. */
  const spent = useRef({ entry: -1, ms: 0 });

  const restart = useCallback(() => {
    sessionStorage.removeItem("howlx-files");
    sessionStorage.removeItem("howlx-selected-index");
    resetAnalyses();
    clearLatestRun();
    setRunKey((key) => key + 1);
  }, []);

  const steps = useMemo(() => buildTour(restart), [restart]);
  const step = steps[stepIndex]!;

  const goTo = useCallback(
    (index: number) => {
      setStepIndex(index % steps.length);
      setEntry((value) => value + 1);
    },
    [steps.length],
  );

  /* ------------------------------------------------------------------ */
  /*  Layout                                                             */
  /*                                                                     */
  /*  The workspace sizes itself as 100vh minus --navbar-height, which   */
  /*  the navbar publishes on :root. The caption bar takes space that    */
  /*  variable knows nothing about, so the shell declares its own value: */
  /*  a local declaration wins for its own subtree, and the navbar root  */
  /*  updates keep working for everything else. On the landing page the  */
  /*  navbar is position: fixed and its wrapper measures zero.           */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    const shell = shellRef.current;
    const navWrap = navWrapRef.current;
    const bar = barRef.current;
    if (!shell || !navWrap || !bar) return;

    const publish = () => {
      const total =
        navWrap.getBoundingClientRect().height + bar.getBoundingClientRect().height;
      shell.style.setProperty("--navbar-height", `${total}px`);
      shell.style.setProperty("--caption-height", `${bar.getBoundingClientRect().height}px`);
    };

    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(navWrap, { box: "border-box" });
    observer.observe(bar, { box: "border-box" });
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
    };
  }, []);

  /* ------------------------------------------------------------------ */
  /*  The tour                                                           */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    if (!playing) return;

    const signal = newSignal();
    if (lastRun.current !== entry) {
      lastRun.current = entry;
      void step.run?.(signal);
    }

    if (spent.current.entry !== entry) spent.current = { entry, ms: 0 };
    const startedAt = performance.now();
    const timer = window.setTimeout(
      () => goTo(stepIndex + 1),
      Math.max(0, step.ms - spent.current.ms),
    );

    return () => {
      cancel(signal);
      window.clearTimeout(timer);
      if (spent.current.entry === entry) spent.current.ms += performance.now() - startedAt;
    };
  }, [playing, step, stepIndex, entry, goTo]);

  // Ready before the tour gets there, and out of the way of the first paint.
  useEffect(() => {
    const timer = window.setTimeout(() => void loadDashboard(), 4_000);
    return () => window.clearTimeout(timer);
  }, []);

  // The pointer belongs to the tour; it goes when the tour stops.
  useEffect(() => {
    if (!playing) hideCursor();
  }, [playing]);

  /**
   * Hand control over the moment the visitor does anything themselves.
   *
   * isTrusted is what separates them from the tour: the clicks and keystrokes
   * the tour dispatches are synthetic and never trusted, so driving the demo
   * does not look like a person interrupting it. A wheel counts too — the
   * tour scrolls the report itself, and would fight a visitor reading it.
   */
  const yieldControl = (event: { isTrusted: boolean }) => {
    if (!event.isTrusted || !playing) return;
    setPlaying(false);
    setTookOver(true);
  };

  const replay = () => {
    goTo(0);
    setTookOver(false);
    setPlaying(true);
  };

  const caption = tookOver
    ? "Paused — you have the controls. Press play to resume the tour."
    : step.caption;

  return (
    <div ref={shellRef} className="relative flex h-screen flex-col overflow-hidden bg-bg">
      <Toaster />

      <div ref={navWrapRef} className="shrink-0" onPointerDownCapture={yieldControl}>
        <NavBar key={runKey} />
      </div>

      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        onPointerDownCapture={yieldControl}
        onWheelCapture={yieldControl}
      >
        {onLanding ? (
          // The poster sits behind the video so the first paint is the owl,
          // not a grey box, while the clip loads.
          <div
            className="demo-landing h-full bg-[#07050c] bg-cover bg-center"
            style={{ backgroundImage: `url(${poster})` }}
          >
            <LandingSection />
          </div>
        ) : onDashboard ? (
          <div className="demo-workspace demo-dashboard h-full overflow-y-auto">
            <Suspense fallback={null}>
              <DashboardView key={runKey} />
            </Suspense>
          </div>
        ) : (
          <div className="demo-workspace h-full">
            {/* The workspace page itself, remounted to start over. */}
            <MainPage key={runKey} />
          </div>
        )}
      </div>

      {/* Over the product and its dialogs, never over the caption bar. A visitor
          who takes over gets the product's own progress dialog instead. */}
      <div
        className="theatre-slot pointer-events-none absolute inset-x-0 top-0 z-[60]"
        onPointerDownCapture={yieldControl}
        onWheelCapture={yieldControl}
      >
        <AnalysisTheatre enabled={!tookOver && path === "/main"} />
      </div>

      {/* ---------------------------------------------------------------- */}
      {/*  Caption bar                                                      */}
      {/* ---------------------------------------------------------------- */}
      <div
        ref={barRef}
        className="relative z-[70] shrink-0 bg-[#0d0b12] font-normal text-neutral-100"
      >
        {/* One segment per step, sized by how long it holds. */}
        <div className="flex h-[3px] w-full gap-[3px] bg-[#0d0b12]" aria-hidden>
          {steps.map((item, index) => (
            <div
              key={index}
              className="relative h-full overflow-hidden bg-white/10"
              style={{ flexGrow: item.ms }}
            >
              {index < stepIndex && <div className="absolute inset-0 bg-primary-light" />}
              {index === stepIndex && (
                <div
                  key={entry}
                  className="demo-progress absolute inset-y-0 left-0 bg-primary-light"
                  style={{
                    animationDuration: `${item.ms}ms`,
                    animationPlayState: playing ? "running" : "paused",
                  }}
                />
              )}
            </div>
          ))}
        </div>

        {/* On a phone the caption takes a row of its own under the controls. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-3">
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => {
                setPlaying((on) => !on);
                setTookOver(false);
              }}
              aria-label={playing ? "Pause the tour" : "Play the tour"}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-white shadow-[0_0_18px_rgba(168,54,255,0.45)] transition hover:bg-primary-light"
            >
              {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
            </button>
            <button
              onClick={() => goTo(stepIndex + 1)}
              aria-label="Next step"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-neutral-300 transition hover:border-white/40 hover:text-white"
            >
              <SkipForward size={15} />
            </button>
            <button
              onClick={replay}
              aria-label="Start over"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-neutral-300 transition hover:border-white/40 hover:text-white"
            >
              <RotateCcw size={15} />
            </button>
          </div>

          <span className="hidden shrink-0 font-medium tabular-nums text-neutral-200 sm:inline">
            {String(stepIndex + 1).padStart(2, "0")}
            <span className="text-neutral-400"> / {String(steps.length).padStart(2, "0")}</span>
          </span>

          {/* Two lines tall whatever the caption, so the workspace above it
              does not jump by a line's height from one step to the next. */}
          <p
            className="order-last flex min-h-[2.75em] min-w-0 flex-1 basis-full items-center text-[13px] leading-snug text-neutral-100 sm:order-none sm:basis-auto sm:text-[15px]"
            aria-live="polite"
          >
            {caption}
          </p>

          <span className="ml-auto shrink-0 rounded-full border border-primary-light/30 bg-primary/15 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-primary-extralight sm:px-3 sm:text-[11px]">
            Demo · sample data<span className="hidden md:inline"> · no server</span>
          </span>
        </div>
      </div>
    </div>
  );
}
