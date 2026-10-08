import type { ProviderName } from '../errors';

/**
 * What a connection may be used for. Each is a separate permission the student is shown
 * and can decline, and ColdPrep asks for the smallest one that does the job (SRS 6.2).
 */
export type OAuthCapability = 'CALENDAR' | 'MAIL_SEND' | 'MAIL_READ';

/** What a token endpoint gives back, with the expiry as a point in time. */
export interface TokenSet {
  readonly accessToken: string;
  /** Null when the provider did not issue a new one; the caller keeps the old one. */
  readonly refreshToken: string | null;
  readonly expiresAt: Date;
  readonly scopes: readonly string[];
}

/** Who the provider says the connected account is. */
export interface Identity {
  /** Stable, provider-side id. */
  readonly accountId: string;
  readonly email: string;
  readonly name: string | null;
}

/**
 * One OAuth provider (NFR-014): the only place that knows its endpoints and
 * parameters. The integrations service drives the flow through this interface and
 * never builds a provider URL itself.
 */
export interface OAuthProvider {
  readonly provider: ProviderName;
  /** The permissions asked for, so Settings can show what was granted (SRS 6.2). */
  readonly scopes: readonly string[];
  /** `capabilities` is everything the connection should be able to do, including what it already can. */
  authorizationUrl(state: string, capabilities?: readonly OAuthCapability[]): string;
  exchangeCode(code: string): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
  fetchIdentity(accessToken: string): Promise<Identity>;
  /**
   * Asks the provider to invalidate the grant. `UNSUPPORTED` means the provider
   * offers no way to do that from outside, which the UI says plainly rather than
   * claiming access was revoked.
   */
  revoke(token: string): Promise<'REVOKED' | 'UNSUPPORTED'>;
}
