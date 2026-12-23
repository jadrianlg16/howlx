/**
 * The tour's pointer.
 *
 * Without one, a click made by the script looks like the screen changing by
 * itself. This glides an arrow to the control, presses it, and only then lets
 * the real click happen, so a visitor sees which button did what.
 *
 * It is decoration around the click and never a condition for it. When the
 * tour is paused or skipped mid-glide the click still lands at once: the next
 * step assumes this one happened.
 */

export type Signal = {
  cancelled: boolean;
  /** Called once, synchronously, when the step is cut short. */
  onCancel: Set<() => void>;
};

export const newSignal = (): Signal => ({ cancelled: false, onCancel: new Set() });

export const cancel = (signal: Signal) => {
  signal.cancelled = true;
  signal.onCancel.forEach((callback) => callback());
  signal.onCancel.clear();
};

/** Wait, or return early the moment the step is cut short. */
export const pause = (ms: number, signal: Signal) =>
  new Promise<void>((resolve) => {
    if (signal.cancelled) return resolve();
    const done = () => {
      window.clearTimeout(timer);
      signal.onCancel.delete(done);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    signal.onCancel.add(done);
  });

export const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const TRAVEL_MS = 650;
const PRESS_MS = 190;
/** How long the arrow lingers after a click before getting out of the way. */
const LINGER_MS = 900;

let arrow: HTMLDivElement | null = null;
let lingering = 0;

const ensureArrow = () => {
  if (arrow?.isConnected) return arrow;
  arrow = document.createElement("div");
  arrow.className = "tour-cursor";
  arrow.setAttribute("aria-hidden", "true");
  arrow.innerHTML =
    '<span class="tour-cursor-ring"></span>' +
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none">' +
    '<path d="M4 2.5 20 11l-7 2-3.2 6.8L4 2.5Z" fill="#fff" stroke="#1b0f29" stroke-width="1.6" stroke-linejoin="round"/>' +
    "</svg>";
  // First appearance comes in from the lower middle, where the captions are.
  arrow.style.transform = `translate(${window.innerWidth / 2}px, ${window.innerHeight * 0.8}px)`;
  document.body.append(arrow);
  // Commit that starting point, or the first glide has nothing to start from.
  arrow.getBoundingClientRect();
  return arrow;
};

export const hideCursor = () => arrow?.classList.remove("is-visible", "is-pressing");

/** Glide to `target`, press it, then run `act` exactly once. */
export const pointAndPress = async (
  target: Element | null,
  act: () => void,
  signal: Signal,
) => {
  const box = target?.getBoundingClientRect();
  if (!target || !box?.width || reducedMotion() || signal.cancelled) {
    act();
    return;
  }

  let acted = false;
  const actOnce = () => {
    if (acted) return;
    acted = true;
    act();
  };
  signal.onCancel.add(actOnce);

  window.clearTimeout(lingering);
  const cursor = ensureArrow();
  cursor.classList.add("is-visible");
  cursor.style.transform = `translate(${box.left + box.width / 2}px, ${box.top + box.height / 2}px)`;
  await pause(TRAVEL_MS, signal);

  if (!signal.cancelled) cursor.classList.add("is-pressing");
  await pause(PRESS_MS, signal);

  signal.onCancel.delete(actOnce);
  actOnce();
  window.clearTimeout(lingering);
  lingering = window.setTimeout(hideCursor, LINGER_MS);
};
