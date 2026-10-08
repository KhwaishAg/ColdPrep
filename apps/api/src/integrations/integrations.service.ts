import { Injectable } from '@nestjs/common';
import { ProviderError, type OAuthCapability, type ProviderName } from '@coldprep/integrations';
import { PROVIDER_LABELS } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { DomainError, NotConfiguredError, ValidationError } from '../common/errors';
import { IntegrationKit } from './integration-kit';

export type RevocationResult = 'REVOKED' | 'UNSUPPORTED' | 'FAILED';

const PROVIDERS: ProviderName[] = ['GOOGLE', 'MICROSOFT'];

/** What a request says it wants to connect; anything unrecognised is the calendar. */
export function toCapability(value: unknown): OAuthCapability {
  return value === 'MAIL_SEND' || value === 'MAIL_READ' ? value : 'CALENDAR';
}

const GRANT_PATTERNS: Record<OAuthCapability, RegExp> = {
  MAIL_SEND: /(gmail\.send|Mail\.Send)$/i,
  // Read-only, and not the broader scopes that would also read: `Mail.Read` must end the scope.
  MAIL_READ: /(gmail\.readonly|Mail\.Read)$/i,
  CALENDAR: /(calendar\.events|Calendars\.ReadWrite|fake\.calendar)$/i,
};

/** Whether the scopes a provider reports granted include what a capability needs. */
function grants(capability: OAuthCapability, scopes: readonly string[]): boolean {
  return scopes.some((s) => GRANT_PATTERNS[capability].test(s));
}

/** Where a student removes an app's permission when ColdPrep cannot do it for them. */
const MANUAL_REVOKE_URL: Record<ProviderName, string> = {
  GOOGLE: 'https://myaccount.google.com/permissions',
  MICROSOFT: 'https://account.live.com/consent/Manage',
};

/**
 * Connected accounts: OAuth connect, disconnect and token revocation (SRS §10,
 * NFR-006).
 *
 * Tokens are encrypted before they are stored and are never returned, logged or
 * put in an audit entry. Disconnecting deletes them: first a revocation request
 * to the provider, then the stored tokens regardless of how that went, because
 * keeping a token the student asked to be rid of is the worse failure.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kit: IntegrationKit,
    private readonly audit: AuditService,
  ) {}

  /** Settings → Calendar and Email Accounts: each provider and its connection. */
  async list(userId: string) {
    const accounts = await this.prisma.connectedAccount.findMany({
      where: { userId, status: { not: 'DISCONNECTED' } },
      orderBy: { connectedAt: 'desc' },
    });

    return PROVIDERS.map((provider) => {
      const account = accounts.find((a) => a.provider === provider);
      return {
        provider,
        name: PROVIDER_LABELS[provider].name,
        calendarName: PROVIDER_LABELS[provider].calendar,
        configured: Boolean(this.kit.oauth[provider]),
        // Whether ColdPrep can revoke access itself, or has to point the student elsewhere.
        revocation: provider === 'GOOGLE' ? 'AUTOMATIC' : 'MANUAL',
        manageUrl: MANUAL_REVOKE_URL[provider],
        account: account
          ? {
              id: account.id,
              email: account.accountEmail,
              displayName: account.displayName,
              status: account.status,
              capabilities: account.capabilities,
              grantedScopes: account.grantedScopes,
              connectedAt: account.connectedAt,
              lastError: account.lastError,
            }
          : null,
      };
    });
  }

  /**
   * Step one of OAuth: where to send the student. The state binds the flow to them.
   *
   * Each capability is asked for separately, so connecting email never rides along with
   * connecting a calendar. What the account can already do is asked for again, because
   * a fresh grant replaces the old one.
   */
  async startConnect(
    userId: string,
    provider: ProviderName,
    capability: OAuthCapability = 'CALENDAR',
  ): Promise<{ authUrl: string }> {
    const oauth = this.kit.oauth[provider];
    if (!oauth) {
      throw new NotConfiguredError(PROVIDER_LABELS[provider].name);
    }
    const existing = await this.prisma.connectedAccount.findMany({
      where: { userId, provider, status: 'CONNECTED' },
      select: { capabilities: true },
    });
    const have = existing
      .flatMap((a) => a.capabilities)
      .filter(
        (c): c is OAuthCapability => c === 'CALENDAR' || c === 'MAIL_SEND' || c === 'MAIL_READ',
      );
    const state = this.kit.signer.sign({ uid: userId, provider, capability });
    return { authUrl: oauth.authorizationUrl(state, [...new Set([...have, capability])]) };
  }

  /**
   * Step two: the provider redirects back. Returns where to send the browser next
   * rather than throwing, because the student is looking at a redirect, not an API
   * response.
   */
  async completeConnect(
    userId: string,
    provider: ProviderName,
    query: { code?: string; state?: string; error?: string },
  ): Promise<{
    ok: boolean;
    reason?: 'denied' | 'invalid' | 'failed' | 'partial';
    capability?: OAuthCapability;
  }> {
    if (query.error) {
      const asked = query.state ? this.kit.signer.verify(query.state) : null;
      return {
        ok: false,
        reason: 'denied',
        capability: toCapability(asked?.capability),
      };
    }

    const state = query.state ? this.kit.signer.verify(query.state) : null;
    // The state must be ours, fresh, for this provider, and started by this student.
    if (!state || state.uid !== userId || state.provider !== provider || !query.code) {
      return { ok: false, reason: 'invalid' };
    }

    const oauth = this.kit.oauth[provider];
    if (!oauth) return { ok: false, reason: 'failed' };
    const capability: OAuthCapability = toCapability(state.capability);

    try {
      const tokens = await oauth.exchangeCode(query.code);
      // The student can untick a permission on the consent screen. What they were not
      // asked about is not assumed, and what they declined is not recorded as granted.
      if (!grants(capability, tokens.scopes)) return { ok: false, reason: 'partial', capability };
      const identity = await oauth.fetchIdentity(tokens.accessToken);

      const existing = await this.prisma.connectedAccount.findUnique({
        where: {
          userId_provider_providerAccountId: {
            userId,
            provider,
            providerAccountId: identity.accountId,
          },
        },
      });

      // Without a refresh token the connection would die within the hour.
      if (!tokens.refreshToken && !existing?.refreshToken) {
        return { ok: false, reason: 'failed' };
      }

      const stored = this.kit.tokens.encryptTokens(
        tokens,
        existing?.refreshToken ? this.kit.tokens.decryptRefresh(existing) : null,
      );
      const capabilities = [...new Set([...(existing?.capabilities ?? []), capability])];

      const account = await this.prisma.connectedAccount.upsert({
        where: {
          userId_provider_providerAccountId: {
            userId,
            provider,
            providerAccountId: identity.accountId,
          },
        },
        create: {
          userId,
          provider,
          providerAccountId: identity.accountId,
          accountEmail: identity.email,
          displayName: identity.name,
          status: 'CONNECTED',
          capabilities,
          grantedScopes: [...tokens.scopes],
          ...stored,
        },
        update: {
          accountEmail: identity.email,
          displayName: identity.name,
          status: 'CONNECTED',
          capabilities,
          grantedScopes: [...tokens.scopes],
          disconnectedAt: null,
          lastError: null,
          lastErrorAt: null,
          ...stored,
        },
      });

      // The first calendar connected becomes the one events are pushed to.
      if (capability === 'CALENDAR') {
        await this.prisma.studentProfile.upsert({
          where: { userId },
          create: { userId, calendarAccountId: account.id },
          update: {},
        });
        await this.prisma.studentProfile.updateMany({
          where: { userId, calendarAccountId: null },
          data: { calendarAccountId: account.id },
        });
      }

      await this.audit.record({
        userId,
        action: 'INTEGRATION_CONNECTED',
        entityType: 'ConnectedAccount',
        entityId: account.id,
        // The scopes granted, never a token.
        metadata: { provider, capabilities, scopes: tokens.scopes },
      });
      return { ok: true, capability };
    } catch (error) {
      if (error instanceof ProviderError || error instanceof Error)
        return { ok: false, reason: 'failed' };
      throw error;
    }
  }

  /**
   * Revokes access and deletes the stored tokens (NFR-006).
   *
   * Order matters: ask the provider to revoke first, while the token still
   * exists to be revoked; then delete the tokens whatever the answer was. A
   * provider outage must not leave the student unable to disconnect.
   */
  async disconnect(
    userId: string,
    provider: ProviderName,
  ): Promise<{ revocation: RevocationResult; manageUrl: string; message: string }> {
    const accounts = await this.prisma.connectedAccount.findMany({
      where: { userId, provider, status: { not: 'DISCONNECTED' } },
    });
    if (accounts.length === 0) {
      throw new DomainError(
        'NOT_CONNECTED',
        `${PROVIDER_LABELS[provider].name} is not connected.`,
        404,
      );
    }

    let revocation: RevocationResult = 'REVOKED';
    const oauth = this.kit.oauth[provider];

    for (const account of accounts) {
      // The refresh token revokes the whole grant; the access token alone would not.
      const token = this.readToken(account);

      if (token && oauth) {
        try {
          const result = await oauth.revoke(token);
          if (result === 'UNSUPPORTED') revocation = 'UNSUPPORTED';
        } catch {
          revocation = 'FAILED';
        }
      } else if (!oauth) {
        revocation = 'FAILED';
      }

      // What was read from the inbox goes with the connection (NFR-008): the student asked
      // ColdPrep to stop having access, so it does not keep what that access brought in.
      const [, , , removed] = await this.prisma.$transaction([
        this.prisma.connectedAccount.update({
          where: { id: account.id },
          data: {
            status: 'DISCONNECTED',
            accessToken: null,
            refreshToken: null,
            expiresAt: null,
            syncCursor: null,
            lastError: null,
            lastErrorAt: null,
            disconnectedAt: new Date(),
          },
        }),
        // Events keep their provider ids, so reconnecting updates rather than duplicates.
        this.prisma.calendarEvent.updateMany({
          where: {
            userId,
            connectedAccountId: account.id,
            syncStatus: { in: ['PENDING', 'FAILED'] },
          },
          data: { syncStatus: 'LOCAL_ONLY', syncError: null },
        }),
        this.prisma.studentProfile.updateMany({
          where: { userId, calendarAccountId: account.id },
          data: { calendarAccountId: null },
        }),
        this.prisma.emailMessage.deleteMany({
          where: { userId, connectedAccountId: account.id, direction: 'INBOUND' },
        }),
      ]);
      if (removed.count > 0) {
        await this.audit.record({
          userId,
          action: 'EMAIL_DATA_DELETED',
          entityType: 'ConnectedAccount',
          entityId: account.id,
          metadata: { messages: removed.count, reason: 'disconnected' },
        });
      }

      await this.audit.record({
        userId,
        action: 'INTEGRATION_DISCONNECTED',
        entityType: 'ConnectedAccount',
        entityId: account.id,
        metadata: { provider, revocation },
      });
    }

    const name = PROVIDER_LABELS[provider].name;
    const message =
      revocation === 'REVOKED'
        ? `${name} access was revoked and ColdPrep deleted its stored tokens.`
        : revocation === 'UNSUPPORTED'
          ? `ColdPrep deleted its stored tokens. ${name} does not allow access to be revoked from outside, so remove ColdPrep from your ${name} account permissions to finish.`
          : `ColdPrep deleted its stored tokens, but could not reach ${name} to revoke access. Remove ColdPrep from your ${name} account permissions to be sure.`;

    return { revocation, manageUrl: MANUAL_REVOKE_URL[provider], message };
  }

  /** The token to revoke, or null if there is none or it cannot be read. */
  private readToken(
    account: Parameters<IntegrationKit['tokens']['decryptRefresh']>[0] &
      Parameters<IntegrationKit['tokens']['decryptAccess']>[0],
  ): string | null {
    try {
      return this.kit.tokens.decryptRefresh(account) ?? this.kit.tokens.decryptAccess(account);
    } catch {
      return null;
    }
  }

  /** Which calendar events are written to, for Settings → Calendar. */
  async describeCalendar(userId: string, provider: ProviderName) {
    const account = await this.prisma.connectedAccount.findFirst({
      where: { userId, provider, status: 'CONNECTED' },
    });
    if (!account) throw new ValidationError(`${PROVIDER_LABELS[provider].name} is not connected.`);
    const calendar = this.kit.calendars[provider];
    if (!calendar) throw new NotConfiguredError(PROVIDER_LABELS[provider].name);
    try {
      const accessToken = await this.kit.tokens.accessTokenFor(account.id, userId);
      return await calendar.describeTargetCalendar(accessToken);
    } catch (error) {
      if (error instanceof ProviderError) {
        throw new DomainError('PROVIDER_FAILED', error.userMessage, 502);
      }
      throw error;
    }
  }
}
