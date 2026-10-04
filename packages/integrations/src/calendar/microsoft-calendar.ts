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

const BASE = 'https://graph.microsoft.com/v1.0/me';

/** Outlook calendars through Microsoft Graph, with `Calendars.ReadWrite`. */
export class MicrosoftCalendar implements CalendarProvider {
  readonly provider = 'MICROSOFT' as const;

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
      'MICROSOFT',
      `${BASE}/events/${encodeURIComponent(providerEventId)}`,
      { method: 'DELETE', headers: bearer(accessToken) },
      this.http,
    );
    if (response.status === 404 || response.status === 410) return;
    await ensureOk('MICROSOFT', response);
  }

  async describeTargetCalendar(
    accessToken: string,
  ): Promise<{ id: string; name: string; timezone: string }> {
    const calendar = await providerJson<{ id?: string; name?: string }>(
      'MICROSOFT',
      `${BASE}/calendar?$select=id,name`,
      { headers: bearer(accessToken) },
      this.http,
    );
    // Times are sent in UTC, so UTC is the zone ColdPrep reports for it.
    return { id: calendar.id ?? 'primary', name: calendar.name ?? 'Calendar', timezone: 'UTC' };
  }

  private async write(
    method: 'POST' | 'PATCH',
    url: string,
    accessToken: string,
    input: ProviderEventInput,
  ): Promise<ProviderEventResult> {
    const result = await providerJson<{ id?: string; webLink?: string }>(
      'MICROSOFT',
      url,
      {
        method,
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify(toGraphBody(input)),
      },
      this.http,
    );
    if (!result.id) throw new ProviderError('MICROSOFT', 'SERVER');
    return {
      providerEventId: result.id,
      providerCalendarId: 'primary',
      htmlLink: result.webLink ?? null,
    };
  }
}

/** Graph reads a bare `dateTime` in the zone named beside it, so these are UTC. */
const graphTime = (date: Date): string => date.toISOString().replace('Z', '').slice(0, 19);

export function toGraphBody(input: ProviderEventInput): Record<string, unknown> {
  const end = effectiveEnd(input);
  const when = input.isAllDay
    ? {
        isAllDay: true,
        start: { dateTime: `${utcDate(input.startsAt)}T00:00:00`, timeZone: 'UTC' },
        end: {
          dateTime: `${utcDate(new Date(Math.max(end.getTime(), input.startsAt.getTime() + 86_400_000)))}T00:00:00`,
          timeZone: 'UTC',
        },
      }
    : {
        isAllDay: false,
        start: { dateTime: graphTime(input.startsAt), timeZone: 'UTC' },
        end: { dateTime: graphTime(end), timeZone: 'UTC' },
      };
  return {
    subject: input.title,
    body: { contentType: 'text', content: descriptionWithLink(input) },
    location: { displayName: input.location ?? '' },
    ...when,
  };
}
