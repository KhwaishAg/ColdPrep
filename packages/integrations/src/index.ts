import { FakeCalendar, FakeOAuth } from './calendar/fake';
import { GoogleCalendar } from './calendar/google-calendar';
import { MicrosoftCalendar } from './calendar/microsoft-calendar';
import type { CalendarRegistry } from './calendar-sync';
import type { HttpOptions } from './http';
import { GoogleOAuth, type GoogleConfig } from './oauth/google';
import { MicrosoftOAuth, type MicrosoftConfig } from './oauth/microsoft';
import type { OAuthRegistry } from './tokens';

export * from './crypto';
export * from './errors';
export * from './http';
export * from './oauth/types';
export * from './oauth/google';
export * from './oauth/microsoft';
export * from './calendar/types';
export * from './calendar/google-calendar';
export * from './calendar/microsoft-calendar';
export * from './calendar/fake';
export * from './tokens';
export * from './calendar-sync';
export * from './reminders';

export interface ProviderCredentials {
  readonly google?: GoogleConfig;
  readonly microsoft?: MicrosoftConfig;
}

/**
 * The providers that are actually configured. A provider with no credentials is
 * simply absent, which is what lets the API say "not set up on this ColdPrep yet"
 * instead of failing in the middle of a redirect.
 */
export function createOAuthRegistry(
  credentials: ProviderCredentials,
  http: HttpOptions = {},
): OAuthRegistry {
  return {
    ...(credentials.google ? { GOOGLE: new GoogleOAuth(credentials.google, http) } : {}),
    ...(credentials.microsoft
      ? { MICROSOFT: new MicrosoftOAuth(credentials.microsoft, http) }
      : {}),
  };
}

export function createCalendarRegistry(
  credentials: ProviderCredentials,
  http: HttpOptions = {},
): CalendarRegistry {
  return {
    ...(credentials.google ? { GOOGLE: new GoogleCalendar(http) } : {}),
    ...(credentials.microsoft ? { MICROSOFT: new MicrosoftCalendar(http) } : {}),
  };
}

/** Test doubles for both registries, wired to the same fake provider. */
export function createFakeRegistries(): {
  oauth: OAuthRegistry & Record<'GOOGLE' | 'MICROSOFT', FakeOAuth>;
  calendars: CalendarRegistry & Record<'GOOGLE' | 'MICROSOFT', FakeCalendar>;
} {
  return {
    oauth: {
      GOOGLE: new FakeOAuth('GOOGLE'),
      MICROSOFT: new FakeOAuth(
        'MICROSOFT',
        { accountId: 'fake-ms', email: 'student@outlook.example', name: 'Student' },
        false,
      ),
    },
    calendars: { GOOGLE: new FakeCalendar('GOOGLE'), MICROSOFT: new FakeCalendar('MICROSOFT') },
  };
}
