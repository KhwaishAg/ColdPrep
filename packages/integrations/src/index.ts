import { FakeCalendar, FakeOAuth } from './calendar/fake';
import { GoogleCalendar } from './calendar/google-calendar';
import { GmailMail } from './mail/gmail';
import { GraphMail } from './mail/graph-mail';
import { FakeMail } from './mail/fake';
import { FakeReader } from './mail/fake-reader';
import { GmailReader } from './mail/gmail-reader';
import { GraphReader } from './mail/graph-reader';
import type { ReaderRegistry } from './mail-sync';
import type { MailRegistry } from './mail-send';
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
export * from './mail/types';
export * from './mail/mime';
export * from './mail/gmail';
export * from './mail/graph-mail';
export * from './mail/fake';
export * from './mail/reader';
export * from './mail/gmail-reader';
export * from './mail/graph-reader';
export * from './mail/fake-reader';
export * from './mail/system-mail';
export * from './mail-sync';
export * from './mail-send';
export * from './storage';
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

export function createMailRegistry(
  credentials: ProviderCredentials,
  http: HttpOptions = {},
): MailRegistry {
  return {
    ...(credentials.google ? { GOOGLE: new GmailMail(http) } : {}),
    ...(credentials.microsoft ? { MICROSOFT: new GraphMail(http) } : {}),
  };
}

export function createReaderRegistry(
  credentials: ProviderCredentials,
  http: HttpOptions = {},
): ReaderRegistry {
  return {
    ...(credentials.google ? { GOOGLE: new GmailReader(http) } : {}),
    ...(credentials.microsoft ? { MICROSOFT: new GraphReader(http) } : {}),
  };
}

/** Test doubles for the registries, wired to the same fake providers. */
export function createFakeRegistries(): {
  oauth: OAuthRegistry & Record<'GOOGLE' | 'MICROSOFT', FakeOAuth>;
  calendars: CalendarRegistry & Record<'GOOGLE' | 'MICROSOFT', FakeCalendar>;
  mail: MailRegistry & Record<'GOOGLE' | 'MICROSOFT', FakeMail>;
  readers: ReaderRegistry & Record<'GOOGLE' | 'MICROSOFT', FakeReader>;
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
    mail: { GOOGLE: new FakeMail('GOOGLE'), MICROSOFT: new FakeMail('MICROSOFT') },
    readers: { GOOGLE: new FakeReader('GOOGLE'), MICROSOFT: new FakeReader('MICROSOFT') },
  };
}
export * from './rotation';
export * from './scan';
export * from './erase';
