/**
 * Calendar dates as whole day numbers (days since 1970-01-01), so date maths is integer
 * maths: "3 days after" is `+ 3`, "how many days late" is a subtraction. Dates are `YYYY-MM-DD`
 * calendar dates with no time zone (see `isoDateSchema`), so UTC is used only as a neutral
 * calendar, never as "the user's time".
 */

const MS_PER_DAY = 86_400_000;

/** "2026-12-04" → 20791. */
export function toDay(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / MS_PER_DAY);
}

/** 20791 → "2026-12-04". */
export function fromDay(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * 20791 → "4 Dec 2026", for sentences in findings. Fixed English format, not the machine's
 * locale, so the engine's output is the same everywhere.
 */
export function formatDay(day: number): string {
  const [y, m, d] = fromDay(day).split('-').map(Number);
  return `${d ?? 1} ${MONTHS[(m ?? 1) - 1] ?? ''} ${y ?? 1970}`;
}

/** Today's date in UTC, as a day number (the default "today" when the caller gives none). */
export function utcToday(now: Date = new Date()): number {
  return Math.floor(now.getTime() / MS_PER_DAY);
}
