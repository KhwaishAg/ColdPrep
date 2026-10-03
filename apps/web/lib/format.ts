/**
 * Date and number formatting.
 *
 * UI 11 asks for a countdown beside every upcoming item, and UI 40 asks for
 * human wording: "Interview in 2 days", not "in 2 d". One place owns that
 * phrasing so it reads the same everywhere.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Local midnight, which is what "today" and "overdue" are measured against. */
function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function calendarDaysUntil(target: Date, now = new Date()): number {
  return Math.round((startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY_MS);
}

/**
 * The countdown beside an upcoming event (UI 11).
 *
 * Counts calendar days rather than elapsed hours: an interview tomorrow at
 * 9 a.m. is "Tomorrow" even at 11 p.m. tonight, which is how a student thinks
 * about it.
 */
export function countdown(target: Date, now = new Date()): string {
  const days = calendarDaysUntil(target, now);

  if (days === 0) {
    const hours = Math.round((target.getTime() - now.getTime()) / (60 * 60 * 1000));
    if (hours <= 0) return 'Now';
    if (hours === 1) return 'In an hour';
    return `In ${hours} hours`;
  }
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days < 0) return `${Math.abs(days)} days ago`;
  if (days < 7) return `In ${days} days`;
  if (days < 14) return 'Next week';
  if (days < 31) return `In ${Math.round(days / 7)} weeks`;
  return formatDate(target);
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  }).format(date);
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(date)
    .toLowerCase();
}

export function formatDateTime(date: Date): string {
  return `${formatDate(date)}, ${formatTime(date)}`;
}

/** "45m", "2h", "2h 30m" — for task estimates and study time. */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/**
 * A percentage with its fraction, because UI 29 insists an analytics number is
 * shown with what produced it.
 */
export function formatRate(numerator: number, denominator: number): string {
  if (denominator === 0) return '—';
  return `${Math.round((numerator / denominator) * 100)}%`;
}

/**
 * A date with no time, such as a drive date, is stored as midnight UTC. Showing
 * it in the viewer's zone would move it to the previous day anywhere west of
 * Greenwich, so it is always formatted in UTC.
 */
export function formatDateOnly(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: date.getUTCFullYear() === new Date().getUTCFullYear() ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** The value a `<input type="date">` expects for a stored date-only value. */
export function dateInputValue(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : '';
}
