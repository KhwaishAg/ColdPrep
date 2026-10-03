/**
 * The calendar provider boundary (NFR-014, SRS 6.3, FR-044).
 *
 * SRS 6.3 is the important constraint: ColdPrep is the system of record, and a
 * calendar entry is a scheduling representation of it. So every method here is
 * a push of local truth outward, and a provider failure leaves local state
 * untouched (SRS 7) — the event keeps its FAILED sync status and the student
 * sees it, rather than the event disappearing.
 *
 * Google Calendar and Microsoft Graph implement this in step 2.2.
 */

export interface ProviderEventInput {
  readonly title: string;
  readonly description?: string;
  readonly startsAt: Date;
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

export interface CalendarProviderPort {
  readonly provider: 'GOOGLE' | 'MICROSOFT';

  createEvent(connectedAccountId: string, input: ProviderEventInput): Promise<ProviderEventResult>;

  updateEvent(
    connectedAccountId: string,
    providerEventId: string,
    input: ProviderEventInput,
  ): Promise<ProviderEventResult>;

  /** Idempotent: deleting an event the provider no longer has is a success. */
  deleteEvent(connectedAccountId: string, providerEventId: string): Promise<void>;

  /** The calendar writes land in, for Settings → Calendar. */
  describeTargetCalendar(
    connectedAccountId: string,
  ): Promise<{ id: string; name: string; timezone: string }>;
}

export const CALENDAR_PROVIDER_REGISTRY = 'CALENDAR_PROVIDER_REGISTRY';
