/**
 * Scroll an element into view inside its own scroll container, and nowhere
 * else.
 *
 * `scrollIntoView` scrolls every scrollable ancestor up to the top-level
 * page, and when this app runs inside an iframe — the guided demo embedded in
 * a portfolio page — that includes the host page: a chat reply arriving
 * while the visitor reads further down made the host jump back up to the
 * embed. This scrolls only the nearest ancestor that scrolls vertically. Only
 * when there is none, and the document is not embedded, does it fall back to
 * `scrollIntoView`, which then has nothing outside to move.
 */

type Block = "start" | "center" | "end";

interface Options {
  behavior?: ScrollBehavior;
  /** Whether this document is the top-level page (not in an iframe). */
  topLevel?: boolean;
}

/** The nearest ancestor of *element* whose content scrolls vertically. */
export function scrollContainer(element: HTMLElement): HTMLElement | null {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

export function scrollWithin(
  element: HTMLElement | null | undefined,
  {
    block = "end",
    behavior = "smooth",
    topLevel = window.top === window.self,
  }: Options & { block?: Block } = {},
): void {
  if (!element) return;

  const container = scrollContainer(element);
  if (!container) {
    if (topLevel) element.scrollIntoView({ behavior, block });
    return;
  }

  const box = element.getBoundingClientRect();
  const frame = container.getBoundingClientRect();
  // Where the element sits in the container's content, not on screen.
  const offset = box.top - frame.top + container.scrollTop;
  const top =
    block === "start"
      ? offset
      : block === "center"
        ? offset - (container.clientHeight - box.height) / 2
        : offset - container.clientHeight + box.height;

  container.scrollTo({ top: Math.max(0, top), behavior });
}

/**
 * Scroll the container holding *element* all the way down: the newest message
 * in a chat, padding included. Same containment as {@link scrollWithin}.
 */
export function scrollToEnd(
  element: HTMLElement | null | undefined,
  { behavior = "smooth", topLevel = window.top === window.self }: Options = {},
): void {
  if (!element) return;

  const container = scrollContainer(element);
  if (!container) {
    if (topLevel) element.scrollIntoView({ behavior, block: "end" });
    return;
  }
  container.scrollTo({ top: container.scrollHeight, behavior });
}
