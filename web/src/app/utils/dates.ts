/**
 * Date and duration helpers shared by the report, the logs table and the stat
 * cards.
 *
 * Two bugs live here, and both come from letting `new Date(string)` guess:
 *
 * 1. The analysis API used to emit `DD/MM/YYYY`. V8 reads a slash-separated
 *    date with the US `MM/DD` heuristic, so `07/08/2026` (7 August) parsed as
 *    8 July, and `13/08/2026` was Invalid Date and silently fell back to
 *    "now". The API now emits ISO `YYYY-MM-DD`; `parseCallDate` still accepts
 *    the old shape so transcripts cached before the change keep working.
 *
 * 2. `new Date("2026-08-13")` — a date-only ISO string — is parsed as UTC
 *    midnight but rendered in local time, so every date west of Greenwich
 *    displayed one day early. `formatCallDate` builds the Date from its parts
 *    instead, which keeps it local.
 */

/** Matches a date-only ISO string: 2026-08-13. */
const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Matches the legacy day-first shape: 13/08/2026. */
const DAY_FIRST = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/**
 * Parse a call date from any shape the app has ever produced, as a LOCAL date.
 * Returns null rather than guessing, so callers decide what an unparseable
 * date means instead of silently getting today.
 */
export function parseCallDate(
  raw: string | Date | null | undefined,
): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;

  const value = raw.trim();
  if (!value) return null;

  const isoOnly = ISO_DATE_ONLY.exec(value);
  if (isoOnly) {
    const [, y, m, d] = isoOnly;
    return localDate(Number(y), Number(m), Number(d));
  }

  const dayFirst = DAY_FIRST.exec(value);
  if (dayFirst) {
    const [, d, m, y] = dayFirst;
    return localDate(Number(y), Number(m), Number(d));
  }

  // Full ISO timestamps (2026-08-13T14:22:00Z) carry their own zone and are
  // safe to hand to the built-in parser.
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function localDate(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  // Rejects impossible dates like 31/02, which the Date constructor would
  // happily roll forward into March.
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Localised date for display, or a dash when the value can't be trusted.
 *
 * *format* is for the screens that spell the month out; without it the date
 * follows the reader's locale.
 */
export function formatCallDate(
  raw: string | Date | null | undefined,
  fallback = "—",
  format: Intl.DateTimeFormatOptions & { locale?: string } = {},
): string {
  const { locale, ...options } = format;
  const parsed = parseCallDate(raw);
  return parsed ? parsed.toLocaleDateString(locale, options) : fallback;
}

/**
 * The calendar day of a DATE column, as `YYYY-MM-DD`.
 *
 * Prisma hands a DATE over as UTC midnight, so its day is the UTC one.
 * Formatting that Date directly shows the day before anywhere west of
 * Greenwich; `formatCallDate` on this string does not.
 */
export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Today, as a DATE column takes it: UTC midnight of the reader's own day.
 *
 * `new Date()` is stored as its UTC day, which in Mexico is already tomorrow
 * from six in the evening.
 */
export function todayAsDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/**
 * `calls.duration` is stored in SECONDS. Several screens printed it raw under
 * a "(min)" heading, so a 7-minute call read "420 min".
 */
export function formatDurationFromSeconds(
  seconds: number | string | null | undefined,
): string {
  const total = typeof seconds === "string" ? parseInt(seconds, 10) : seconds;
  if (total === null || total === undefined || isNaN(total) || total < 0) {
    return "—";
  }

  const whole = Math.round(total);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;

  const pad = (n: number) => n.toString().padStart(2, "0");
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(secs)}`
    : `${minutes}:${pad(secs)}`;
}

/** `HH:MM:SS` or `MM:SS` to seconds. Returns 0 for anything unparseable. */
export function parseDurationToSeconds(
  duration: string | number | null | undefined,
): number {
  if (typeof duration === "number") return Math.max(0, Math.round(duration));
  if (!duration) return 0;

  const parts = duration.split(":").map((part) => parseInt(part, 10));
  if (parts.some((part) => isNaN(part))) return 0;

  return parts.reduce((total, part) => total * 60 + part, 0);
}
