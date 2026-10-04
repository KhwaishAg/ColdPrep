import { describe, expect, it } from 'vitest';
import { GoogleCalendar, toGoogleBody } from './calendar/google-calendar';
import { MicrosoftCalendar, toGraphBody } from './calendar/microsoft-calendar';
import type { ProviderEventInput } from './calendar/types';
import { ProviderError, classifyStatus } from './errors';
import { GoogleOAuth } from './oauth/google';
import { MicrosoftOAuth } from './oauth/microsoft';

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/** A `fetch` that records what it was asked and answers from a queue. */
function fakeFetch(...responses: { status?: number; json?: unknown }[]) {
  const calls: Recorded[] = [];
  const impl = ((url: string, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: init.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: String(init.body ?? ''),
    });
    const next = responses.shift() ?? { status: 200, json: {} };
    const status = next.status ?? 200;
    return Promise.resolve(
      new Response(status === 204 ? null : JSON.stringify(next.json ?? {}), { status }),
    );
  }) as typeof fetch;
  return { calls, http: { fetchImpl: impl } };
}

const event: ProviderEventInput = {
  title: 'Epsilon online assessment',
  description: 'Bring ID',
  startsAt: new Date('2026-10-10T04:30:00Z'),
  endsAt: null,
  isAllDay: false,
  timezone: 'Asia/Kolkata',
  location: 'Lab 3',
  meetingUrl: 'https://assess.example/x',
};

describe('error classification', () => {
  it('retries what is temporary and not what is final', () => {
    expect(new ProviderError('GOOGLE', classifyStatus(429)).retryable).toBe(true);
    expect(new ProviderError('GOOGLE', classifyStatus(503)).retryable).toBe(true);
    expect(new ProviderError('GOOGLE', classifyStatus(401)).retryable).toBe(false);
    expect(new ProviderError('GOOGLE', classifyStatus(400)).retryable).toBe(false);
  });
  it('tells a rate-limited 403 from a permission one', () => {
    expect(classifyStatus(403, 'rateLimitExceeded')).toBe('RATE_LIMIT');
    expect(classifyStatus(403, 'insufficientPermissions')).toBe('AUTH');
  });
  it('words failures for the student, without provider detail', () => {
    expect(new ProviderError('MICROSOFT', 'AUTH').userMessage).toBe(
      'Microsoft no longer lets ColdPrep use your calendar. Reconnect it in Settings.',
    );
  });
});

describe('Google', () => {
  const config = {
    clientId: 'cid',
    clientSecret: 'secret',
    redirectUri: 'http://localhost:4000/integrations/google/callback',
  };

  it('asks for the calendar.events scope and nothing wider', () => {
    const url = new URL(new GoogleOAuth(config).authorizationUrl('STATE'));
    const scope = url.searchParams.get('scope') ?? '';
    expect(scope).toContain('https://www.googleapis.com/auth/calendar.events');
    expect(scope).not.toMatch(/gmail|drive|contacts/);
    expect(url.searchParams.get('state')).toBe('STATE');
    expect(url.searchParams.get('access_type')).toBe('offline');
  });

  it('exchanges a code for tokens with an expiry', async () => {
    const { calls, http } = fakeFetch({
      json: { access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: 'x y' },
    });
    const now = new Date('2026-10-10T00:00:00Z');
    const tokens = await new GoogleOAuth(config, http, () => now).exchangeCode('CODE');
    expect(tokens).toMatchObject({ accessToken: 'a', refreshToken: 'r', scopes: ['x', 'y'] });
    expect(tokens.expiresAt.toISOString()).toBe('2026-10-10T01:00:00.000Z');
    expect(calls[0]?.body).toContain('grant_type=authorization_code');
  });

  it('treats a revoked grant on refresh as an auth failure', async () => {
    const { http } = fakeFetch({ status: 400, json: { error: 'invalid_grant' } });
    await expect(new GoogleOAuth(config, http).refresh('r')).rejects.toMatchObject({
      kind: 'AUTH',
    });
  });

  it('revokes, and counts an already-invalid token as revoked', async () => {
    const a = fakeFetch({ status: 200 });
    expect(await new GoogleOAuth(config, a.http).revoke('tok')).toBe('REVOKED');
    expect(a.calls[0]?.url).toBe('https://oauth2.googleapis.com/revoke');
    const b = fakeFetch({ status: 400 });
    expect(await new GoogleOAuth(config, b.http).revoke('tok')).toBe('REVOKED');
  });

  it('creates, updates and deletes events, sending the token only as a bearer header', async () => {
    const { calls, http } = fakeFetch(
      { json: { id: 'g1', htmlLink: 'https://cal/g1' } },
      { json: { id: 'g1' } },
      { status: 204 },
    );
    const cal = new GoogleCalendar(http);
    const created = await cal.createEvent('TOKEN', event);
    expect(created).toEqual({
      providerEventId: 'g1',
      providerCalendarId: 'primary',
      htmlLink: 'https://cal/g1',
    });
    await cal.updateEvent('TOKEN', 'g1', event);
    await cal.deleteEvent('TOKEN', 'g1');

    expect(calls.map((c) => c.method)).toEqual(['POST', 'PATCH', 'DELETE']);
    expect(calls[1]?.url).toMatch(/\/events\/g1$/);
    for (const call of calls) {
      expect(call.headers.authorization).toBe('Bearer TOKEN');
      expect(call.url).not.toContain('TOKEN');
      expect(call.body).not.toContain('TOKEN');
    }
  });

  it('treats deleting an event that is already gone as success', async () => {
    const { http } = fakeFetch({ status: 404 });
    await expect(new GoogleCalendar(http).deleteEvent('T', 'gone')).resolves.toBeUndefined();
    const gone = fakeFetch({ status: 410 });
    await expect(new GoogleCalendar(gone.http).deleteEvent('T', 'gone')).resolves.toBeUndefined();
  });

  it('classifies a failed create without leaking the response', async () => {
    const { http } = fakeFetch({ status: 503, json: { error: { message: 'secret detail' } } });
    const error = await new GoogleCalendar(http).createEvent('T', event).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ kind: 'SERVER', retryable: true });
    expect(String((error as Error).message)).not.toContain('secret detail');
  });

  it('turns a network failure into a retryable error', async () => {
    const http = { fetchImpl: (() => Promise.reject(new Error('socket hang up'))) as typeof fetch };
    await expect(new GoogleCalendar(http).createEvent('T', event)).rejects.toMatchObject({
      kind: 'NETWORK',
      retryable: true,
    });
  });

  it('builds a timed event with a one-hour default length and the link in the description', () => {
    const body = toGoogleBody(event) as Record<string, { dateTime: string }>;
    expect(body.start?.dateTime).toBe('2026-10-10T04:30:00.000Z');
    expect(body.end?.dateTime).toBe('2026-10-10T05:30:00.000Z');
    expect(String((body as Record<string, unknown>).description)).toContain(
      'https://assess.example/x',
    );
  });

  it('builds an all-day event that ends on the following day', () => {
    const body = toGoogleBody({
      ...event,
      isAllDay: true,
      startsAt: new Date('2026-10-10T00:00:00Z'),
    }) as Record<string, { date: string }>;
    expect(body.start).toEqual({ date: '2026-10-10' });
    expect(body.end).toEqual({ date: '2026-10-11' });
  });
});

describe('Microsoft', () => {
  const config = {
    clientId: 'cid',
    clientSecret: 'secret',
    tenantId: 'common',
    redirectUri: 'http://localhost:4000/integrations/microsoft/callback',
  };

  it('asks for calendar access and offline_access, but not mail', () => {
    const url = new URL(new MicrosoftOAuth(config).authorizationUrl('S'));
    const scope = url.searchParams.get('scope') ?? '';
    expect(scope).toContain('Calendars.ReadWrite');
    expect(scope).toContain('offline_access');
    expect(scope).not.toMatch(/Mail|Files|Contacts/);
    expect(url.pathname).toBe('/common/oauth2/v2.0/authorize');
  });

  it('says plainly that revocation is not available, instead of claiming it', async () => {
    expect(await new MicrosoftOAuth(config).revoke()).toBe('UNSUPPORTED');
  });

  it('reads the account identity from Graph', async () => {
    const { http } = fakeFetch({
      json: { id: 'ms1', displayName: 'Asha', mail: null, userPrincipalName: 'asha@uni.example' },
    });
    expect(await new MicrosoftOAuth(config, http).fetchIdentity('T')).toEqual({
      accountId: 'ms1',
      email: 'asha@uni.example',
      name: 'Asha',
    });
  });

  it('creates and deletes events through Graph', async () => {
    const { calls, http } = fakeFetch(
      { json: { id: 'm1', webLink: 'https://outlook/m1' } },
      { status: 204 },
    );
    const cal = new MicrosoftCalendar(http);
    expect((await cal.createEvent('T', event)).providerEventId).toBe('m1');
    await cal.deleteEvent('T', 'm1');
    expect(calls[0]?.url).toBe('https://graph.microsoft.com/v1.0/me/events');
    expect(calls[1]?.method).toBe('DELETE');
  });

  it('sends UTC wall-clock times, which Graph reads in the zone beside them', () => {
    const body = toGraphBody(event) as Record<string, { dateTime: string; timeZone: string }>;
    expect(body.start).toEqual({ dateTime: '2026-10-10T04:30:00', timeZone: 'UTC' });
    expect(body.end).toEqual({ dateTime: '2026-10-10T05:30:00', timeZone: 'UTC' });
  });
});
