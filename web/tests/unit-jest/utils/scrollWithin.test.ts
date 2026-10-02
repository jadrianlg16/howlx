/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest } from "@jest/globals";
import {
  scrollContainer,
  scrollToEnd,
  scrollWithin,
} from "@/app/utils/scrollWithin";

/**
 * jsdom has no layout, so each case states the geometry: a container 300px
 * tall, scrolled 100px down, holding an element whose box is given in
 * viewport coordinates.
 */
function layout(
  elementBox: { top: number; height: number },
  { scrollable = true } = {},
) {
  const page = document.createElement("div");
  const container = document.createElement("div");
  const element = document.createElement("div");
  if (scrollable) container.style.overflowY = "auto";
  container.appendChild(element);
  page.appendChild(container);
  document.body.appendChild(page);

  const rect = (top: number, height: number) =>
    ({ top, height, bottom: top + height }) as DOMRect;
  container.getBoundingClientRect = () => rect(50, 300);
  Object.defineProperty(container, "clientHeight", { value: 300 });
  container.scrollTop = 100;
  element.getBoundingClientRect = () => rect(elementBox.top, elementBox.height);

  const scrollTo = jest.fn();
  container.scrollTo = scrollTo as unknown as typeof container.scrollTo;
  const scrollIntoView = jest.fn();
  element.scrollIntoView = scrollIntoView;
  return { container, element, scrollTo, scrollIntoView };
}

/** The `top` the container was asked to scroll to. */
const target = (scrollTo: jest.Mock) =>
  (scrollTo.mock.calls[0]?.[0] as { top: number }).top;

describe("scrollWithin", () => {
  it("scrolls only the container, never the element's ancestors", () => {
    const { element, scrollTo, scrollIntoView } = layout({
      top: 500,
      height: 20,
    });
    scrollWithin(element);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("brings the bottom of the element to the bottom of the container", () => {
    // Content offset 500 - 50 + 100 = 550; its bottom at 570 shows at 300.
    const { element, scrollTo } = layout({ top: 500, height: 20 });
    scrollWithin(element);
    expect(target(scrollTo)).toBe(270);
  });

  it("centres the element when asked", () => {
    const { element, scrollTo } = layout({ top: 500, height: 20 });
    scrollWithin(element, { block: "center" });
    expect(target(scrollTo)).toBe(550 - (300 - 20) / 2);
  });

  it("never scrolls above the top", () => {
    const { element, scrollTo } = layout({ top: 60, height: 20 });
    scrollWithin(element);
    expect(target(scrollTo)).toBe(0);
  });

  it("falls back to scrollIntoView only in a top-level document", () => {
    const top = layout({ top: 500, height: 20 }, { scrollable: false });
    scrollWithin(top.element, { topLevel: true });
    expect(top.scrollIntoView).toHaveBeenCalledTimes(1);

    // Embedded, there is nothing it may scroll: the host page is not ours.
    const embedded = layout({ top: 500, height: 20 }, { scrollable: false });
    scrollWithin(embedded.element, { topLevel: false });
    expect(embedded.scrollIntoView).not.toHaveBeenCalled();
    expect(embedded.scrollTo).not.toHaveBeenCalled();
  });

  it("ignores a missing element", () => {
    expect(() => scrollWithin(null)).not.toThrow();
  });
});

describe("scrollToEnd", () => {
  it("scrolls the container to its full height, padding included", () => {
    const { container, element, scrollTo, scrollIntoView } = layout({
      top: 500,
      height: 0,
    });
    Object.defineProperty(container, "scrollHeight", { value: 900 });
    scrollToEnd(element);
    expect(scrollTo).toHaveBeenCalledWith({ top: 900, behavior: "smooth" });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing when embedded and nothing of its own scrolls", () => {
    const { element, scrollIntoView } = layout(
      { top: 500, height: 0 },
      { scrollable: false },
    );
    scrollToEnd(element, { topLevel: false });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("scrollContainer", () => {
  it("finds the nearest ancestor that scrolls vertically", () => {
    const { container, element } = layout({ top: 0, height: 10 });
    expect(scrollContainer(element)).toBe(container);
  });
});
