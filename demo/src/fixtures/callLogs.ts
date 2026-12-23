import type { CallLogEntry } from "@/app/utils/types/callLogTypes";

/**
 * Ninety days of invented calls for the dashboard, in the shape
 * `GET /api/callLogs` returns.
 *
 * Dates are counted back from today, because the dashboard's own filters are:
 * a fixed set would read as "no calls in this period" a month after the build.
 * The rest comes from a seeded generator, so every visit shows the same
 * figures. The companies are the ones in ./trpc.ts.
 */

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

/** `mood` is the centre of a company's satisfaction; `share` its slice of calls. */
const COMPANIES = [
  { name: "Alphatech", share: 0.36, mood: 8.1 },
  { name: "Betasoft", share: 0.27, mood: 7.4 },
  { name: "Gammaworks", share: 0.22, mood: 5.2 },
  { name: "Deltacorp", share: 0.15, mood: 7.7 },
];

const CATEGORIES: [string, number][] = [
  ["Customer Support", 0.38],
  ["Technology", 0.24],
  ["Finance", 0.18],
  ["Sales", 0.13],
  ["Operations", 0.07],
];

const CLIENTS = ["Miguel Cuesta", "Dana Duarte", "Lewis Herrera", "Max Villalobos"];

const pick = <T,>(items: T[], weight: (item: T) => number, roll: number): T => {
  let left = roll;
  for (const item of items) {
    left -= weight(item);
    if (left <= 0) return item;
  }
  return items[items.length - 1]!;
};

const isoDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

export function buildCallLogs(today = new Date()): CallLogEntry[] {
  const random = seeded(20_488);
  const logs: CallLogEntry[] = [];

  for (let age = 89; age >= 0; age -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - age);
    // Waves rather than weekdays, so the curve does not depend on the visit's date.
    const wave = 2.6 + Math.sin(age / 3.1) * 1.5 + (89 - age) / 60;
    const count = Math.max(0, Math.round(wave + (random() - 0.5) * 2.4));

    for (let i = 0; i < count; i += 1) {
      const company = pick(COMPANIES, (c) => c.share, random());
      const spread = (random() + random() + random() - 1.5) * 4;
      const satisfaction = Math.max(1, Math.min(10, Math.round(company.mood + spread)));
      const mood = satisfaction >= 7 ? "Positive" : satisfaction >= 5 ? "Neutral" : "Negative";
      logs.push({
        id: logs.length + 1,
        callDate: isoDay(date),
        client: CLIENTS[COMPANIES.indexOf(company)]!,
        clientCompany: company.name,
        consultant_id: 1,
        category: pick(CATEGORIES, ([, share]) => share, random())[0],
        rating: mood,
        sentiment: mood,
        satisfaction,
        time: Math.round(180 + random() * 780),
      });
    }
  }
  return logs;
}
