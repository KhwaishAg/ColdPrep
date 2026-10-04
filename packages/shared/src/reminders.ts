/**
 * Reminder timing (FR-045).
 *
 * A reminder is stored as an absolute `remindAt`, and the offset the student
 * chose ("1 day before") is kept beside it. Keeping both is what lets an event
 * that moves be rescheduled exactly, instead of the reminder drifting or the
 * student having to set it up again.
 *
 * Pure functions, shared by the API, the worker and the web app.
 */

export const MINUTE = 60 * 1000;

/** The choices offered in the UI. Anything else is a custom offset. */
export const REMINDER_PRESETS: readonly { minutes: number; label: string }[] = [
  { minutes: 10, label: '10 minutes before' },
  { minutes: 30, label: '30 minutes before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 180, label: '3 hours before' },
  { minutes: 1440, label: '1 day before' },
  { minutes: 2880, label: '2 days before' },
];

/** Reminders a new event gets when the student has not chosen their own. */
export const DEFAULT_REMINDER_OFFSETS: readonly number[] = [60, 1440];

/** More than a week ahead is a plan, not a reminder. */
export const MAX_REMINDER_OFFSET_MINUTES = 7 * 24 * 60;
export const MAX_REMINDERS_PER_EVENT = 5;

/** When a reminder with this offset fires for an event starting at `startsAt`. */
export function remindAtFor(startsAt: Date, offsetMinutes: number): Date {
  return new Date(startsAt.getTime() - offsetMinutes * MINUTE);
}

/** "1 hour before", "2 days before", "45 minutes before". */
export function describeOffset(minutes: number): string {
  const preset = REMINDER_PRESETS.find((p) => p.minutes === minutes);
  if (preset) return preset.label;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} ${days === 1 ? 'day' : 'days'} before`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} before`;
  }
  return `${minutes} minutes before`;
}

/**
 * Cleans a list of offsets from the UI or the profile: whole minutes within
 * range, no duplicates, longest lead first, capped.
 */
export function normaliseOffsets(offsets: readonly number[]): number[] {
  const ok = offsets
    .filter((m) => Number.isInteger(m) && m >= 1 && m <= MAX_REMINDER_OFFSET_MINUTES)
    .filter((m, i, all) => all.indexOf(m) === i)
    .sort((a, b) => b - a);
  return ok.slice(0, MAX_REMINDERS_PER_EVENT);
}

export interface PlannedReminder {
  readonly offsetMinutes: number;
  readonly remindAt: Date;
}

/**
 * The reminders to create for an event. One whose time has already passed is
 * left out: a reminder for something that is about to start in ten minutes, set
 * "1 day before", would fire the instant it is saved and tell the student
 * nothing they can use.
 */
export function planReminders(
  startsAt: Date,
  offsets: readonly number[],
  now: Date = new Date(),
): PlannedReminder[] {
  return normaliseOffsets(offsets)
    .map((offsetMinutes) => ({ offsetMinutes, remindAt: remindAtFor(startsAt, offsetMinutes) }))
    .filter((r) => r.remindAt.getTime() > now.getTime());
}

/** One line for a notification, e.g. "Starts in 1 hour" or "Starts tomorrow, 10:00 am". */
export function reminderBody(
  startsAt: Date,
  now: Date = new Date(),
  timeZone = 'Asia/Kolkata',
): string {
  const minutes = Math.round((startsAt.getTime() - now.getTime()) / MINUTE);
  if (minutes <= 0) return 'Starting now';
  if (minutes < 60) return `Starts in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  if (minutes < 360) {
    const hours = Math.round(minutes / 60);
    return `Starts in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(startsAt)
    .toLowerCase();
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 24 * 60 * MINUTE));
  const day = dayKey(startsAt);
  if (day === today) return `Starts today, ${time}`;
  if (day === tomorrow) return `Starts tomorrow, ${time}`;
  const date = new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
  }).format(startsAt);
  return `Starts ${date}, ${time}`;
}
