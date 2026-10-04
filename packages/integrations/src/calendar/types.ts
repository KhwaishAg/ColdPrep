import type { ProviderName } from '../errors';

/**
 * The calendar provider boundary (NFR-014, SRS 6.3, FR-044).
 *
 * ColdPrep is the system of record and a calendar entry is a scheduling
 * representation of it, so every method is a push of local truth outward. A
 * failure here never changes local state (SRS 7): the event keeps existing and
 * says its sync failed.
 */
export interface ProviderEventInput {
  readonly title: string;
  readonly description?: string;
  readonly startsAt: Date;
  /** Null means the provider's default length, which the adapters make one hour. */
  readonly endsAt: Date | null;
  readonly isAllDay: boolean;
  readonly timezone: string;
  readonly location?: string;
  readonly meetingUrl?: string;
}

export interface ProviderEventResult {
  readonly providerEventId: string;
  readonly providerCalendarId: string;
  readonly htmlLink: string | null;
}

export interface CalendarProvider {
  readonly provider: ProviderName;
  createEvent(accessToken: string, input: ProviderEventInput): Promise<ProviderEventResult>;
  updateEvent(
    accessToken: string,
    providerEventId: string,
    input: ProviderEventInput,
  ): Promise<ProviderEventResult>;
  /** Idempotent: deleting an event the provider no longer has is a success. */
  deleteEvent(accessToken: string, providerEventId: string): Promise<void>;
  /** The calendar writes land in, for Settings → Calendar. */
  describeTargetCalendar(
    accessToken: string,
  ): Promise<{ id: string; name: string; timezone: string }>;
}

const HOUR = 60 * 60 * 1000;

/** The end the provider needs: given, or an hour after the start. */
export function effectiveEnd(input: ProviderEventInput): Date {
  return input.endsAt ?? new Date(input.startsAt.getTime() + HOUR);
}

/** The text body: the description, then the meeting link if there is one. */
export function descriptionWithLink(input: ProviderEventInput): string {
  return [input.description, input.meetingUrl ? `Meeting link: ${input.meetingUrl}` : '']
    .filter((part): part is string => Boolean(part))
    .join('\n\n');
}

/** `YYYY-MM-DD` of an instant in UTC, for all-day events (stored as midnight UTC). */
export function utcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
