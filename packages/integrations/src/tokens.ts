import type { ConnectedAccount, PrismaClient } from '@coldprep/db';
import type { TokenCipher } from './crypto';
import { ProviderError, type ProviderName } from './errors';
import type { OAuthProvider, TokenSet } from './oauth/types';

export type OAuthRegistry = Partial<Record<ProviderName, OAuthProvider>>;

/** The cipher purposes, so an access token can never decrypt as a refresh token. */
export const PURPOSE = { access: 'oauth:access', refresh: 'oauth:refresh' } as const;

/** Refresh a little early, so a token is never used in its last seconds. */
const REFRESH_MARGIN_MS = 60_000;

/**
 * Hands out a usable access token for a connected account (NFR-006).
 *
 * Tokens live encrypted in the database. This decrypts one, refreshes it when it
 * is close to expiry, and writes the new one back encrypted. If the provider
 * says the grant is gone, the account is marked as needing reconnection rather
 * than retried forever — and the error that reaches the caller is a
 * `ProviderError`, never a token or a provider response.
 */
export class TokenManager {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly cipher: TokenCipher,
    private readonly oauth: OAuthRegistry,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The encrypted columns for a token set, for storing on a `ConnectedAccount`. */
  encryptTokens(tokens: TokenSet, existingRefreshToken?: string | null) {
    const access = this.cipher.encrypt(tokens.accessToken, PURPOSE.access);
    const refreshPlain = tokens.refreshToken ?? existingRefreshToken ?? null;
    return {
      accessToken: access.value,
      refreshToken: refreshPlain ? this.cipher.encrypt(refreshPlain, PURPOSE.refresh).value : null,
      keyVersion: access.keyVersion,
      expiresAt: tokens.expiresAt,
    };
  }

  decryptRefresh(account: Pick<ConnectedAccount, 'refreshToken' | 'keyVersion'>): string | null {
    return account.refreshToken
      ? this.cipher.decrypt(account.refreshToken, account.keyVersion, PURPOSE.refresh)
      : null;
  }

  decryptAccess(account: Pick<ConnectedAccount, 'accessToken' | 'keyVersion'>): string | null {
    return account.accessToken
      ? this.cipher.decrypt(account.accessToken, account.keyVersion, PURPOSE.access)
      : null;
  }

  async accessTokenFor(accountId: string, userId: string): Promise<string> {
    const account = await this.prisma.connectedAccount.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) throw new ProviderError('GOOGLE', 'AUTH');
    const provider = account.provider;
    if (account.status !== 'CONNECTED' || !account.accessToken) {
      throw new ProviderError(provider, 'AUTH');
    }

    const fresh =
      account.expiresAt && account.expiresAt.getTime() - this.now().getTime() > REFRESH_MARGIN_MS;
    if (fresh) return this.decryptAccess(account) as string;

    return this.refresh(account);
  }

  private async refresh(account: ConnectedAccount): Promise<string> {
    const oauth = this.oauth[account.provider];
    if (!oauth) throw new ProviderError(account.provider, 'CONFIG');
    const refreshToken = this.decryptRefresh(account);
    if (!refreshToken) {
      await this.markNeedsReconnect(account.id, account.provider);
      throw new ProviderError(account.provider, 'AUTH');
    }

    try {
      const tokens = await oauth.refresh(refreshToken);
      const stored = this.encryptTokens(tokens, refreshToken);
      await this.prisma.connectedAccount.update({
        where: { id: account.id },
        data: { ...stored, lastError: null, lastErrorAt: null },
      });
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof ProviderError && error.kind === 'AUTH') {
        await this.markNeedsReconnect(account.id, account.provider);
      }
      throw error;
    }
  }

  /** Records that the grant is gone, so Settings can ask for a reconnect. */
  async markNeedsReconnect(accountId: string, provider: ProviderName): Promise<void> {
    await this.prisma.connectedAccount.updateMany({
      where: { id: accountId, status: 'CONNECTED' },
      data: {
        status: 'EXPIRED',
        lastError: new ProviderError(provider, 'AUTH').userMessage,
        lastErrorAt: this.now(),
      },
    });
  }
}
