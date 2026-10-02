import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "react-hot-toast";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";

import NavBar from "@/app/_components/nav/navBar";
import MainPage from "@/app/(pages)/main/page";

import { buildTour } from "./tour";

/**
 * The demo shell.
 *
 * Everything inside the frame is the product: the navigation bar and the
 * workspace page are imported from the application source, not rebuilt. What
 * this file adds is the part a visitor needs and a signed-in consultant does
 * not — a caption explaining what is happening, transport controls, and a
 * standing label saying this is sample data with nothing running behind it.
 */
export function DemoApp() {
  /** Bumped to remount the workspace, which is how the tour starts over. */
  const [runKey, setRunKey] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  /** True once the visitor has touched anything themselves. */
  const [tookOver, setTookOver] = useState(false);

  const shellRef = useRef<HTMLDivElement>(null);
  const navWrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** The step whose run has already fired, so pausing never repeats it. */
  const lastRun = useRef<number | null>(null);

  const restart = useCallback(() => {
    sessionStorage.removeItem("howlx-files");
    sessionStorage.removeItem("howlx-selected-index");
    setRunKey((key) => key + 1);
  }, []);

  const steps = useMemo(() => buildTour(restart), [restart]);
  const step = steps[stepIndex]!;

  /* ------------------------------------------------------------------ */
  /*  Layout                                                             */
  /*                                                                     */
  /*  The workspace sizes itself as 100vh minus --navbar-height, which   */
  /*  the navbar publishes on :root. The caption bar takes space that    */
  /*  variable knows nothing about, so the shell declares its own value: */
  /*  a local declaration wins for its own subtree, and the navbar root  */
  /*  updates keep working for everything else.                          */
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

    const signal = { cancelled: false };
    if (lastRun.current !== stepIndex) {
      lastRun.current = stepIndex;
      void step.run?.(signal);
    }

    const timer = window.setTimeout(
      () => setStepIndex((index) => (index + 1) % steps.length),
      step.ms,
    );

    return () => {
      signal.cancelled = true;
      window.clearTimeout(timer);
    };
  }, [playing, step, stepIndex, steps.length]);

  /**
   * Hand control over the moment the visitor does anything themselves.
   *
   * isTrusted is what separates them from the tour: the clicks and keystrokes
   * the tour dispatches are synthetic and never trusted, so driving the demo
   * does not look like a person interrupting it.
   */
  const yieldControl = (event: { isTrusted: boolean }) => {
    if (!event.isTrusted || !playing) return;
    setPlaying(false);
    setTookOver(true);
  };

  const replay = () => {
    restart();
    lastRun.current = null;
    setStepIndex(0);
    setTookOver(false);
    setPlaying(true);
  };

  const skip = () => {
    lastRun.current = null;
    setStepIndex((index) => (index + 1) % steps.length);
  };

  return (
    <div ref={shellRef} className="flex h-screen flex-col overflow-hidden bg-bg">
      <Toaster />

      <div ref={navWrapRef} className="shrink-0" onPointerDownCapture={yieldControl}>
        <NavBar />
      </div>

      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        onPointerDownCapture={yieldControl}
      >
        {/* The workspace page itself, remounted to start over. */}
        <MainPage key={runKey} />
      </div>

      {/* ---------------------------------------------------------------- */}
      {/*  Caption bar                                                      */}
      {/* ---------------------------------------------------------------- */}
      <div
        ref={barRef}
        className="z-50 shrink-0 border-t border-neutral-800 bg-neutral-900 px-4 py-3 text-neutral-100 sm:px-6"
      >
        <div className="mx-auto flex max-w-6xl items-center gap-4">
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => {
                setPlaying((on) => !on);
                setTookOver(false);
              }}
              aria-label={playing ? "Pause the tour" : "Play the tour"}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white transition hover:bg-primary-light"
            >
              {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
            </button>
            <button
              onClick={skip}
              aria-label="Next step"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-neutral-700 text-neutral-300 transition hover:border-neutral-500 hover:text-white"
            >
              <SkipForward size={14} />
            </button>
            <button
              onClick={replay}
              aria-label="Start over"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-neutral-700 text-neutral-300 transition hover:border-neutral-500 hover:text-white"
            >
              <RotateCcw size={14} />
            </button>
          </div>

          <div className="min-w-0 flex-1">
            {/* In the demo's own chrome rather than over the workspace, where
                it covered the assistant panel's title. */}
            <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary-light sm:text-[11px]">
              Demo · sample data · no server
            </p>
            <p className="text-sm leading-snug text-neutral-200 sm:text-[15px]">
              {tookOver
                ? "Paused — you have the controls. Press play to resume the tour."
                : step.caption}
            </p>
          </div>

          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
            {steps.map((_, index) => (
              <span
                key={index}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  index === stepIndex ? "w-5 bg-primary" : "w-1.5 bg-neutral-700"
                }`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
