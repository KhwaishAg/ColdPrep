import { ProviderError, type ProviderErrorKind, type ProviderName } from '../errors';
import type { OAuthCapability, OAuthProvider, TokenSet } from '../oauth/types';
import type { CalendarProvider, ProviderEventInput, ProviderEventResult } from './types';

/**
 * An in-memory calendar and OAuth provider for tests.
 *
 * Real adapters are exercised against canned HTTP in their own specs; the
 * integration tests need something that behaves like a provider end to end —
 * creates, updates and deletes events, issues and refreshes tokens, revokes —
 * and can be told to fail, which is how "a provider failure leaves local data
 * unchanged" (SRS 7) is proven rather than assumed.
 */
export class FakeCalendar implements CalendarProvider {
  readonly events = new Map<string, ProviderEventInput>();
  readonly calls: string[] = [];
  private failures: ProviderErrorKind[] = [];
  private counter = 0;

  constructor(readonly provider: ProviderName = 'GOOGLE') {}

  /** The next `count` calls fail with this kind of error. */
  failNext(kind: ProviderErrorKind, count = 1): void {
    this.failures = Array.from({ length: count }, () => kind);
  }

  private maybeFail(): void {
    const kind = this.failures.shift();
    if (kind) throw new ProviderError(this.provider, kind, kind === 'AUTH' ? 401 : 503);
  }

  createEvent(accessToken: string, input: ProviderEventInput): Promise<ProviderEventResult> {
    this.calls.push('create');
    this.maybeFail();
    this.counter += 1;
    const id = `fake-${this.provider.toLowerCase()}-${this.counter}`;
    this.events.set(id, input);
    return Promise.resolve({ providerEventId: id, providerCalendarId: 'primary', htmlLink: null });
  }

  updateEvent(
    accessToken: string,
    providerEventId: string,
    input: ProviderEventInput,
  ): Promise<ProviderEventResult> {
    this.calls.push('update');
    this.maybeFail();
    if (!this.events.has(providerEventId)) {
      return Promise.reject(new ProviderError(this.provider, 'CLIENT', 404));
    }
    this.events.set(providerEventId, input);
    return Promise.resolve({ providerEventId, providerCalendarId: 'primary', htmlLink: null });
  }

  deleteEvent(accessToken: string, providerEventId: string): Promise<void> {
    this.calls.push('delete');
    this.maybeFail();
    this.events.delete(providerEventId);
    return Promise.resolve();
  }

  describeTargetCalendar(): Promise<{ id: string; name: string; timezone: string }> {
    return Promise.resolve({ id: 'primary', name: 'Fake calendar', timezone: 'Asia/Kolkata' });
  }
}

export class FakeOAuth implements OAuthProvider {
  readonly scopes = ['fake.calendar'];
  /** What the last authorisation asked for. */
  lastCapabilities: readonly OAuthCapability[] = ['CALENDAR'];
  /** Set false to behave like a student who unticks the mail permission on the consent screen. */
  grantMail = true;
  readonly revoked: string[] = [];
  refreshCalls = 0;
  /** Set to make the next `refresh` fail as a revoked grant would. */
  rejectRefresh = false;

  constructor(
    readonly provider: ProviderName = 'GOOGLE',
    private readonly identity = {
      accountId: 'fake-account',
      email: 'student@example.test',
      name: 'Student',
    },
    private readonly revokable = true,
  ) {}

  authorizationUrl(state: string, capabilities: readonly OAuthCapability[] = ['CALENDAR']): string {
    this.lastCapabilities = capabilities;
    return `https://fake.example/authorize?state=${encodeURIComponent(state)}`;
  }

  /** The scopes a provider would report granted for what was asked. */
  private granted(): string[] {
    return [
      ...(this.lastCapabilities.includes('CALENDAR') ? ['fake.calendar'] : []),
      ...(this.lastCapabilities.includes('MAIL_SEND') && this.grantMail
        ? ['https://www.googleapis.com/auth/gmail.send']
        : []),
      ...(this.lastCapabilities.includes('MAIL_READ') && this.grantMail
        ? ['https://www.googleapis.com/auth/gmail.readonly']
        : []),
    ];
  }

  exchangeCode(code: string): Promise<TokenSet> {
    return Promise.resolve({
      accessToken: `access-for-${code}`,
      refreshToken: `refresh-for-${code}`,
      expiresAt: new Date(Date.now() + 3600_000),
      scopes: this.granted(),
    });
  }

  refresh(_refreshToken: string): Promise<TokenSet> {
    this.refreshCalls += 1;
    if (this.rejectRefresh) return Promise.reject(new ProviderError(this.provider, 'AUTH', 400));
    return Promise.resolve({
      accessToken: `refreshed-${this.refreshCalls}`,
      refreshToken: null,
      expiresAt: new Date(Date.now() + 3600_000),
      scopes: this.scopes,
    });
  }

  fetchIdentity(): Promise<{ accountId: string; email: string; name: string | null }> {
    return Promise.resolve(this.identity);
  }

  revoke(token: string): Promise<'REVOKED' | 'UNSUPPORTED'> {
    if (!this.revokable) return Promise.resolve('UNSUPPORTED');
    this.revoked.push(token);
    return Promise.resolve('REVOKED');
  }
}
