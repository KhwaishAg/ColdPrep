import { ProviderError } from '../errors';
import { bearer, ensureOk, providerJson, providerRequest, type HttpOptions } from '../http';
import {
  descriptionWithLink,
  effectiveEnd,
  utcDate,
  type CalendarProvider,
  type ProviderEventInput,
  type ProviderEventResult,
} from './types';

const BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary';

/** Google Calendar, through the REST API with the `calendar.events` scope only. */
export class GoogleCalendar implements CalendarProvider {
  readonly provider = 'GOOGLE' as const;

  constructor(private readonly http: HttpOptions = {}) {}

  createEvent(accessToken: string, input: ProviderEventInput): Promise<ProviderEventResult> {
    return this.write('POST', `${BASE}/events`, accessToken, input);
  }

  updateEvent(
    accessToken: string,
    providerEventId: string,
    input: ProviderEventInput,
  ): Promise<ProviderEventResult> {
    return this.write(
      'PATCH',
      `${BASE}/events/${encodeURIComponent(providerEventId)}`,
      accessToken,
      input,
    );
  }

  async deleteEvent(accessToken: string, providerEventId: string): Promise<void> {
    const response = await providerRequest(
      'GOOGLE',
      `${BASE}/events/${encodeURIComponent(providerEventId)}`,
      { method: 'DELETE', headers: bearer(accessToken) },
      this.http,
    );
    // Already gone (404) or deleted earlier (410) is the outcome we wanted.
    if (response.status === 404 || response.status === 410) return;
    await ensureOk('GOOGLE', response);
  }

  async describeTargetCalendar(
    accessToken: string,
  ): Promise<{ id: string; name: string; timezone: string }> {
    // `calendar.events` cannot read the calendar resource itself, but listing events
    // returns its name and time zone, which is all Settings needs to show.
    const list = await providerJson<{ summary?: string; timeZone?: string }>(
      'GOOGLE',
      `${BASE}/events?maxResults=1&fields=summary,timeZone`,
      { headers: bearer(accessToken) },
      this.http,
    );
    return {
      id: 'primary',
      name: list.summary ?? 'Primary calendar',
      timezone: list.timeZone ?? 'UTC',
    };
  }

  private async write(
    method: 'POST' | 'PATCH',
    url: string,
    accessToken: string,
    input: ProviderEventInput,
  ): Promise<ProviderEventResult> {
    const result = await providerJson<{ id?: string; htmlLink?: string }>(
      'GOOGLE',
      url,
      {
        method,
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify(toGoogleBody(input)),
      },
      this.http,
    );
    if (!result.id) throw new ProviderError('GOOGLE', 'SERVER');
    return {
      providerEventId: result.id,
      providerCalendarId: 'primary',
      htmlLink: result.htmlLink ?? null,
    };
  }
}

export function toGoogleBody(input: ProviderEventInput): Record<string, unknown> {
  const end = effectiveEnd(input);
  const when = input.isAllDay
    ? {
        // An all-day event ends on the day after its last day.
        start: { date: utcDate(input.startsAt) },
        end: {
          date: utcDate(new Date(Math.max(end.getTime(), input.startsAt.getTime() + 86_400_000))),
        },
      }
    : {
        start: { dateTime: input.startsAt.toISOString(), timeZone: input.timezone },
        end: { dateTime: end.toISOString(), timeZone: input.timezone },
      };
  return {
    summary: input.title,
    description: descriptionWithLink(input),
    location: input.location ?? '',
    ...when,
  };
}
