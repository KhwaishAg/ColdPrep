import { ProviderError } from '../errors';
import { bearer, formBody, providerJson, type HttpOptions } from '../http';
import type { Identity, OAuthCapability, OAuthProvider, TokenSet } from './types';

export interface MicrosoftConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly tenantId: string;
  readonly redirectUri: string;
}

/**
 * Calendar read and write, plus the standard sign-in scopes. `offline_access` is
 * what yields a refresh token. Nothing about mail or files is requested.
 */
const BASE = [
  'openid',
  'email',
  'profile',
  'offline_access',
  'https://graph.microsoft.com/User.Read',
] as const;

/** Sending mail is `Mail.Send`: it can send and cannot read the mailbox. */
const CAPABILITY_SCOPES: Record<OAuthCapability, string> = {
  CALENDAR: 'https://graph.microsoft.com/Calendars.ReadWrite',
  MAIL_SEND: 'https://graph.microsoft.com/Mail.Send',
  MAIL_READ: 'https://graph.microsoft.com/Mail.Read',
};

const SCOPES = [...BASE, CAPABILITY_SCOPES.CALENDAR] as const;

const scopesFor = (capabilities: readonly OAuthCapability[]): string[] => [
  ...BASE,
  ...new Set(capabilities.map((c) => CAPABILITY_SCOPES[c])),
];

interface MicrosoftTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

export class MicrosoftOAuth implements OAuthProvider {
  readonly provider = 'MICROSOFT' as const;
  readonly scopes: readonly string[] = SCOPES;

  constructor(
    private readonly config: MicrosoftConfig,
    private readonly http: HttpOptions = {},
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get authority(): string {
    return `https://login.microsoftonline.com/${encodeURIComponent(this.config.tenantId)}/oauth2/v2.0`;
  }

  authorizationUrl(state: string, capabilities: readonly OAuthCapability[] = ['CALENDAR']): string {
    const params = new URLSearchParams({
      client_id: this.config.clientId,
      response_type: 'code',
      redirect_uri: this.config.redirectUri,
      response_mode: 'query',
      scope: scopesFor(capabilities).join(' '),
      prompt: 'select_account',
      state,
    });
    return `${this.authority}/authorize?${params.toString()}`;
  }

  async exchangeCode(code: string): Promise<TokenSet> {
    const form = formBody({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      code,
      redirect_uri: this.config.redirectUri,
      grant_type: 'authorization_code',
    });
    const body = await providerJson<MicrosoftTokenResponse>(
      'MICROSOFT',
      `${this.authority}/token`,
      { method: 'POST', ...form },
      this.http,
    );
    return this.toTokenSet(body);
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    const form = formBody({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    try {
      const body = await providerJson<MicrosoftTokenResponse>(
        'MICROSOFT',
        `${this.authority}/token`,
        { method: 'POST', ...form },
        this.http,
      );
      return this.toTokenSet(body);
    } catch (error) {
      if (error instanceof ProviderError && (error.status === 400 || error.status === 401)) {
        throw new ProviderError('MICROSOFT', 'AUTH', error.status);
      }
      throw error;
    }
  }

  async fetchIdentity(accessToken: string): Promise<Identity> {
    const me = await providerJson<{
      id: string;
      displayName?: string;
      mail?: string | null;
      userPrincipalName?: string;
    }>(
      'MICROSOFT',
      'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName',
      { headers: bearer(accessToken) },
      this.http,
    );
    const email = me.mail ?? me.userPrincipalName;
    if (!me.id || !email) throw new ProviderError('MICROSOFT', 'CLIENT');
    return { accountId: me.id, email, name: me.displayName ?? null };
  }

  /**
   * Microsoft's v2 endpoint has no per-token revocation call. The only server-side
   * option, `revokeSignInSessions`, signs the student out of every Microsoft app,
   * which is far too blunt to run on a disconnect. So tokens are deleted here and
   * the student is told where to remove the app's permission.
   */
  revoke(): Promise<'REVOKED' | 'UNSUPPORTED'> {
    return Promise.resolve('UNSUPPORTED');
  }

  private toTokenSet(body: MicrosoftTokenResponse): TokenSet {
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? null,
      expiresAt: new Date(this.now().getTime() + body.expires_in * 1000),
      scopes: body.scope ? body.scope.split(' ') : [...SCOPES],
    };
  }
}
