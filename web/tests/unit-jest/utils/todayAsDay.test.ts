/** @jest-environment node */
import { dayOf, todayAsDay } from "@/app/utils/dates";

describe("todayAsDay", () => {
  it.each([
    ["just after midnight", 0, 5],
    ["late in the evening", 23, 55],
  ])("is the reader's own day %s", (_when, hour, minute) => {
    const now = new Date(2026, 2, 1, hour, minute);
    expect(dayOf(todayAsDay(now))).toBe("2026-03-01");
  });
});
