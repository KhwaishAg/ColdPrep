import { ProviderError } from '../errors';
import {
  bearer,
  ensureOk,
  formBody,
  providerJson,
  providerRequest,
  type HttpOptions,
} from '../http';
import type { Identity, OAuthCapability, OAuthProvider, TokenSet } from './types';

export interface GoogleConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
}

/**
 * Calendar events and nothing wider (SRS 6.2: the minimum practical scopes).
 * `openid email profile` only identify the account for Settings; they grant no
 * access to mail, drive or contacts.
 */
const IDENTITY = ['openid', 'email', 'profile'] as const;

/**
 * One scope per thing the connection may do. Sending mail is `gmail.send`: it can send
 * and cannot read anything in the mailbox, which is the smallest grant that does the job.
 */
const CAPABILITY_SCOPES: Record<OAuthCapability, string> = {
  CALENDAR: 'https://www.googleapis.com/auth/calendar.events',
  MAIL_SEND: 'https://www.googleapis.com/auth/gmail.send',
  // Read-only: it can read mail and cannot send, change or delete any. Asked for separately,
  // and only when the student chooses to have replies tracked.
  MAIL_READ: 'https://www.googleapis.com/auth/gmail.readonly',
};

const SCOPES = [...IDENTITY, CAPABILITY_SCOPES.CALENDAR] as const;

const scopesFor = (capabilities: readonly OAuthCapability[]): string[] => [
  ...IDENTITY,
  ...new Set(capabilities.map((c) => CAPABILITY_SCOPES[c])),
];

interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

export class GoogleOAuth implements OAuthProvider {
  readonly provider = 'GOOGLE' as const;
  readonly scopes: readonly string[] = SCOPES;

  constructor(
    private readonly config: GoogleConfig,
    private readonly http: HttpOptions = {},
    private readonly now: () => Date = () => new Date(),
  ) {}

  authorizationUrl(state: string, capabilities: readonly OAuthCapability[] = ['CALENDAR']): string {
    const params = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      response_type: 'code',
      scope: scopesFor(capabilities).join(' '),
      // Offline access with an explicit consent screen is what makes Google issue
      // a refresh token every time, including on a reconnect.
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCode(code: string): Promise<TokenSet> {
    const form = formBody({
      code,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      redirect_uri: this.config.redirectUri,
      grant_type: 'authorization_code',
    });
    const body = await providerJson<GoogleTokenResponse>(
      'GOOGLE',
      'https://oauth2.googleapis.com/token',
      { method: 'POST', ...form },
      this.http,
    );
    return this.toTokenSet(body);
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    const form = formBody({
      refresh_token: refreshToken,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      grant_type: 'refresh_token',
    });
    try {
      const body = await providerJson<GoogleTokenResponse>(
        'GOOGLE',
        'https://oauth2.googleapis.com/token',
        { method: 'POST', ...form },
        this.http,
      );
      return this.toTokenSet(body);
    } catch (error) {
      // A 400 from the refresh endpoint is `invalid_grant`: access was revoked.
      if (error instanceof ProviderError && (error.status === 400 || error.status === 401)) {
        throw new ProviderError('GOOGLE', 'AUTH', error.status);
      }
      throw error;
    }
  }

  async fetchIdentity(accessToken: string): Promise<Identity> {
    const me = await providerJson<{ sub: string; email?: string; name?: string }>(
      'GOOGLE',
      'https://openidconnect.googleapis.com/v1/userinfo',
      { headers: bearer(accessToken) },
      this.http,
    );
    if (!me.sub || !me.email) throw new ProviderError('GOOGLE', 'CLIENT');
    return { accountId: me.sub, email: me.email, name: me.name ?? null };
  }

  async revoke(token: string): Promise<'REVOKED' | 'UNSUPPORTED'> {
    const form = formBody({ token });
    const response = await providerRequest(
      'GOOGLE',
      'https://oauth2.googleapis.com/revoke',
      { method: 'POST', ...form },
      this.http,
    );
    // 400 means the token is already invalid, which is the state we wanted.
    if (response.status === 400) return 'REVOKED';
    await ensureOk('GOOGLE', response);
    return 'REVOKED';
  }

  private toTokenSet(body: GoogleTokenResponse): TokenSet {
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? null,
      expiresAt: new Date(this.now().getTime() + body.expires_in * 1000),
      scopes: body.scope ? body.scope.split(' ') : [...SCOPES],
    };
  }
}
