import type { TaskPriority, TaskStatus } from './enums';

/**
 * Task logic shared by the API and the web app (FR-050 to FR-054).
 *
 * Pure functions: "what is today" in a student's time zone, where a dragged card
 * lands, and how the Today page groups its tasks. These are the places a
 * Kanban board and a daily list quietly go wrong — a day boundary an hour off, an
 * ordering that collapses after enough drags — so they are unit tests rather than
 * hopes.
 */

// ---- the student's day -------------------------------------------------------

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/** Whether this looks like an IANA zone the runtime knows. */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Milliseconds a zone is ahead of UTC at an instant. */
function offsetAt(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export interface DayBounds {
  /** The instant the local day began. */
  readonly start: Date;
  /** The instant the next local day begins; the day is `[start, end)`. */
  readonly end: Date;
  /** `YYYY-MM-DD` of the local day. */
  readonly key: string;
}

/**
 * The calendar day containing `now` in `timeZone`, as a pair of instants.
 * "Due today" and "overdue" are measured against these, so a task due 11 p.m.
 * is today for the student even when it is already tomorrow in UTC.
 */
export function dayBounds(now: Date, timeZone: string = DEFAULT_TIME_ZONE): DayBounds {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(now);
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const midnightUtc = Date.UTC(y, m - 1, d);
  // The zone's offset at that local midnight (it can differ from the offset now across a DST change).
  const start = new Date(midnightUtc - offsetAt(new Date(midnightUtc), zone));
  const nextMidnightUtc = Date.UTC(y, m - 1, d + 1);
  const end = new Date(nextMidnightUtc - offsetAt(new Date(nextMidnightUtc), zone));
  return { start, end, key };
}

// ---- ordering ---------------------------------------------------------------------

/** The gap left between cards when they are first placed or appended. */
export const ORDER_STEP = 1024;

/**
 * Where a card dropped between two neighbours should sit (FR-053).
 *
 * Positions are floats, so dropping a card between two others rewrites only that
 * card. Dropping at the top or bottom steps off the end by a fixed amount. After
 * enough drags into the same gap the floats get too close to tell apart; the
 * caller checks `needsRebalance` and renumbers the column when that happens.
 */
export function orderBetween(
  before: number | null | undefined,
  after: number | null | undefined,
): number {
  if (before == null && after == null) return 0;
  if (before == null) return (after as number) - ORDER_STEP;
  if (after == null) return before + ORDER_STEP;
  return (before + after) / 2;
}

export function needsRebalance(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

/** Evenly spaced positions for a column of `count` cards. */
export function rebalancedOrders(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i * ORDER_STEP);
}

// ---- the Today list -----------------------------------------------------------------

export interface TodayTask {
  readonly id: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly dueAt: Date | null;
  readonly completedAt: Date | null;
  /** In the board's Today column. */
  readonly inTodayColumn: boolean;
}

export const OPEN_STATUSES: readonly TaskStatus[] = ['OPEN', 'IN_PROGRESS'];

export function isOpen(task: Pick<TodayTask, 'status'>): boolean {
  return OPEN_STATUSES.includes(task.status);
}

/** Open, with a due date before today began. */
export function isOverdue(task: Pick<TodayTask, 'status' | 'dueAt'>, day: DayBounds): boolean {
  return isOpen(task) && task.dueAt !== null && task.dueAt.getTime() < day.start.getTime();
}

/**
 * Whether a task belongs on today's list (FR-052): open and due today or overdue,
 * or pulled into the board's Today column, or finished today (so the progress
 * count "4 of 7" does not shrink the moment something is ticked off).
 */
export function belongsToToday(task: TodayTask, day: DayBounds): boolean {
  if (task.status === 'DONE') {
    return (
      task.completedAt !== null &&
      task.completedAt.getTime() >= day.start.getTime() &&
      task.completedAt.getTime() < day.end.getTime()
    );
  }
  if (!isOpen(task)) return false;
  if (task.inTodayColumn) return true;
  return task.dueAt !== null && task.dueAt.getTime() < day.end.getTime();
}

export interface TodayProgress {
  readonly done: number;
  readonly total: number;
}

export function todayProgress(tasks: readonly Pick<TodayTask, 'status'>[]): TodayProgress {
  return { done: tasks.filter((t) => t.status === 'DONE').length, total: tasks.length };
}

/** The order the groups appear in (UI §24). */
export const PRIORITY_ORDER: readonly TaskPriority[] = ['MUST_DO', 'SHOULD_DO', 'IF_TIME'];
