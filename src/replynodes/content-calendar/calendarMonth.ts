// Month-grid date math on plain YYYY-MM-DD days. The calendar's days are
// already in its time zone, so everything here stays in UTC to avoid the
// browser's own zone shifting a day.

/** "2026-12" for a day "2026-12-23". */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** The month `delta` months from `month` ("2026-12" + 1 = "2027-01"). */
export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

/** "December 2026". */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "Wed, Dec 24". */
export function dayLabel(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Every day shown for `month`: whole weeks from Monday to Sunday, so the
 * first and last rows include days of the months around it.
 */
export function monthGrid(month: string): { day: string; inMonth: boolean }[] {
  const [year, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, m - 1, 1));
  const last = new Date(Date.UTC(year, m, 0));
  // getUTCDay: Sunday is 0. Step back to Monday.
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  const end = new Date(last);
  end.setUTCDate(last.getUTCDate() + ((7 - last.getUTCDay()) % 7));

  const count = (end.getTime() - start.getTime()) / 86_400_000 + 1;
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const day = date.toISOString().slice(0, 10);
    return { day, inMonth: monthOf(day) === month };
  });
}

/** Today in the browser, as YYYY-MM-DD, until the server's day arrives. */
export function localToday(): string {
  return new Date().toLocaleDateString("en-CA");
}
