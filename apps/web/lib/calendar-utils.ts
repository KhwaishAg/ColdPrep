/**
 * Date maths for the calendar views (UI §23), in the student's own time zone.
 *
 * Days are local calendar days, weeks start on Monday (the Indian academic
 * convention), and a month is always drawn as six full weeks so the grid does not
 * change height as you page through it. Pure functions, so the awkward cases
 * (month ends, events that cross midnight) are unit tests rather than surprises.
 */

export type CalendarView = 'month' | 'week' | 'agenda';

export const startOfDay = (date: Date): Date => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

export const addDays = (date: Date, days: number): Date => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

export const addMonths = (date: Date, months: number): Date => {
  // Pin to the first, so Jan 31 + 1 month is February, not March 3rd.
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
};

export const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** Monday of the week containing `date`. */
export const startOfWeek = (date: Date): Date => {
  const d = startOfDay(date);
  const offset = (d.getDay() + 6) % 7; // Monday = 0
  return addDays(d, -offset);
};

/** The 42 days of a month grid: whole weeks, starting on a Monday. */
export function monthGrid(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function weekDays(anchor: Date): Date[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The window of events a view needs from the API: `[from, to)`. */
export function rangeFor(view: CalendarView, anchor: Date): { from: Date; to: Date } {
  if (view === 'month') {
    const grid = monthGrid(anchor);
    return { from: grid[0] as Date, to: addDays(grid[41] as Date, 1) };
  }
  if (view === 'week') {
    const days = weekDays(anchor);
    return { from: days[0] as Date, to: addDays(days[6] as Date, 1) };
  }
  // Agenda: from the start of the anchor day, a month ahead.
  const from = startOfDay(anchor);
  return { from, to: addDays(from, 31) };
}

/** Paging: a month, a week, or a fortnight at a time. */
export function shiftAnchor(view: CalendarView, anchor: Date, direction: -1 | 1): Date {
  if (view === 'month') return addMonths(anchor, direction);
  if (view === 'week') return addDays(anchor, 7 * direction);
  return addDays(anchor, 14 * direction);
}

export function titleFor(view: CalendarView, anchor: Date): string {
  const month = (d: Date, withYear: boolean) =>
    new Intl.DateTimeFormat('en-IN', {
      month: 'long',
      ...(withYear ? { year: 'numeric' as const } : {}),
    }).format(d);
  if (view === 'month') return month(anchor, true);
  if (view === 'week') {
    const days = weekDays(anchor);
    const first = days[0] as Date;
    const last = days[6] as Date;
    const short = (d: Date) =>
      new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(d);
    return `${short(first)} – ${short(last)}, ${last.getFullYear()}`;
  }
  const from = startOfDay(anchor);
  const to = addDays(from, 30);
  const short = (d: Date) =>
    new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(d);
  return `${short(from)} – ${short(to)}`;
}

interface Spanning {
  startsAt: string;
  endsAt: string | null;
}

/**
 * Whether an event falls on a given day. One that crosses midnight appears on
 * every day it touches; an event with no end is just its start day.
 */
export function occursOn(event: Spanning, day: Date): boolean {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = addDays(startOfDay(day), 1).getTime();
  const start = new Date(event.startsAt).getTime();
  if (start >= dayEnd) return false;
  // With an end, it is on the day if it is still running after the day begins; an event
  // that ends exactly at midnight belongs to the day it ran in, not the next.
  return event.endsAt ? new Date(event.endsAt).getTime() > dayStart : start >= dayStart;
}

/** Events on each day, earliest first, keyed by `YYYY-MM-DD` of the local day. */
export function groupByDay<T extends Spanning>(
  events: readonly T[],
  days: readonly Date[],
): Map<string, T[]> {
  const sorted = [...events].sort(
    (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
  );
  return new Map(days.map((day) => [dayKey(day), sorted.filter((e) => occursOn(e, day))]));
}

export const dayKey = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** "Today", "Tomorrow", "Wed 8 Oct" — the heading above a day's events. */
export function dayHeading(day: Date, now: Date = new Date()): string {
  const diff = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(day);
}
