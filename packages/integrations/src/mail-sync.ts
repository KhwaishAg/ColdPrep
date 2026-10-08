import type { ConnectedAccount, PrismaClient } from '@coldprep/db';
import { cancelForReply } from '@coldprep/db';
import { TERMINAL_STAGES, classifyReply, freshText } from '@coldprep/shared';
import { ProviderError, type ProviderName } from './errors';
import { asInboxError, type InboundMail, type MailReader } from './mail/reader';
import type { TokenManager } from './tokens';

export type ReaderRegistry = Partial<Record<ProviderName, MailReader>>;

export interface MailSyncResult {
  /** Messages the provider returned, new or not. */
  fetched: number;
  /** Messages stored for the first time. */
  stored: number;
  /** Of those, how many are replies from someone else. */
  replies: number;
  threads: number;
  domains: number;
}

export type MailSyncOutcome =
  | { readonly outcome: 'DONE'; readonly result: MailSyncResult; readonly newReplyIds: string[] }
  | { readonly outcome: 'SKIPPED'; readonly reason: string }
  | { readonly outcome: 'RETRY'; readonly error: ProviderError }
  | { readonly outcome: 'FAILED'; readonly message: string };

/** How far back the first look goes, and how far back each later one overlaps. */
const FIRST_LOOK_DAYS = 30;
const OVERLAP_MS = 24 * 3600_000;
/** Conversations older than this are not looked at again. */
const THREAD_AGE_DAYS = 90;
const MAX_THREADS = 100;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';

/**
 * Reads replies into ColdPrep (FR-031, FR-032, FR-036, NFR-008).
 *
 * It looks in exactly two places: the conversations ColdPrep started, and mail from the
 * domains of companies the student is tracking. Nothing else in the mailbox is asked for.
 * What it stores is the message text and who sent it, matched to the outreach, company and
 * application it belongs to.
 *
 * Running it twice stores nothing twice: a message is identified by the provider's id,
 * and the database refuses a second copy. That is what makes a retry after a failure safe
 * (FR-036). A failure is written to the account, in a sentence, and a transient one is
 * handed back for the queue to retry.
 */
export class MailSyncRunner {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly tokens: TokenManager,
    private readonly readers: ReaderRegistry,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async sync(args: {
    userId: string;
    accountId?: string;
    isLastAttempt: boolean;
  }): Promise<MailSyncOutcome> {
    const { userId } = args;
    const account = await this.prisma.connectedAccount.findFirst({
      where: {
        userId,
        status: 'CONNECTED',
        capabilities: { has: 'MAIL_READ' },
        ...(args.accountId ? { id: args.accountId } : {}),
      },
      orderBy: { connectedAt: 'desc' },
    });
    if (!account) {
      return { outcome: 'SKIPPED', reason: 'Reading replies is not turned on for any account.' };
    }
    const reader = this.readers[account.provider];
    if (!reader) {
      const error = new ProviderError(account.provider, 'CONFIG', undefined, 'inbox');
      return { outcome: 'FAILED', message: error.userMessage };
    }

    try {
      const accessToken = await this.tokens.accessTokenFor(account.id, userId);
      return await this.read(userId, account, reader, accessToken);
    } catch (error) {
      return this.failed(account, error, args.isLastAttempt);
    }
  }

  private async read(
    userId: string,
    account: ConnectedAccount,
    reader: MailReader,
    accessToken: string,
  ): Promise<MailSyncOutcome> {
    const now = this.now();

    // ---- what to look at ---------------------------------------------------------
    const outreaches = await this.prisma.outreach.findMany({
      where: {
        userId,
        providerThreadId: { not: null },
        sentAt: { gte: new Date(now.getTime() - THREAD_AGE_DAYS * 86_400_000) },
      },
      orderBy: { sentAt: 'desc' },
      take: MAX_THREADS,
      select: { id: true, providerThreadId: true, applicationId: true, companyId: true },
    });
    const byThread = new Map(
      outreaches.flatMap((o) => (o.providerThreadId ? [[o.providerThreadId, o] as const] : [])),
    );

    const tracked = await this.trackedCompanies(userId);
    const domains = tracked.map((c) => c.domain);
    const since = account.lastSyncedAt
      ? new Date(account.lastSyncedAt.getTime() - OVERLAP_MS)
      : new Date(now.getTime() - FIRST_LOOK_DAYS * 86_400_000);

    // ---- reading -------------------------------------------------------------------
    const found = new Map<string, InboundMail>();
    for (const threadId of byThread.keys()) {
      for (const m of await reader.threadMessages(accessToken, threadId)) {
        found.set(m.providerMessageId, m);
      }
    }
    if (domains.length > 0) {
      for (const m of await reader.fromDomains(accessToken, domains, since)) {
        if (!found.has(m.providerMessageId)) found.set(m.providerMessageId, m);
      }
    }

    // ---- storing -------------------------------------------------------------------
    const own = account.accountEmail.toLowerCase();
    const companyByDomain = new Map(tracked.map((c) => [c.domain, c.id] as const));
    let stored = 0;
    const newReplyIds: string[] = [];

    for (const m of [...found.values()].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())) {
      const outbound = m.fromEmail.toLowerCase() === own;
      const thread = byThread.get(m.providerThreadId);

      let companyId = thread?.companyId ?? null;
      let applicationId = thread?.applicationId ?? null;
      let matchedBy: 'THREAD' | 'DOMAIN' | null = thread ? 'THREAD' : null;
      if (!thread && !outbound) {
        const domain = m.fromEmail.split('@')[1]?.toLowerCase() ?? '';
        const company = [...companyByDomain.entries()].find(
          ([d]) => domain === d || domain.endsWith(`.${d}`),
        );
        if (!company) continue; // not from anyone being tracked: never kept
        companyId = company[1];
        applicationId = await this.onlyApplication(userId, companyId);
        matchedBy = 'DOMAIN';
      }
      if (!matchedBy) continue;

      try {
        const row = await this.prisma.emailMessage.create({
          data: {
            userId,
            connectedAccountId: account.id,
            provider: account.provider,
            providerMessageId: m.providerMessageId,
            providerThreadId: m.providerThreadId,
            direction: outbound ? 'OUTBOUND' : 'INBOUND',
            subject: m.subject.slice(0, 300),
            fromEmail: m.fromEmail,
            fromName: m.fromName,
            toEmails: [...m.toEmails],
            ccEmails: [...m.ccEmails],
            bodyPreview: freshText(m.bodyText).replace(/\s+/g, ' ').trim().slice(0, 200),
            bodyText: m.bodyText,
            sentAt: m.sentAt,
            receivedAt: outbound ? null : m.sentAt,
            outreachId: thread?.id ?? null,
            applicationId,
            companyId,
            matchedBy,
          },
          select: { id: true },
        });
        stored += 1;
        if (!outbound) {
          newReplyIds.push(row.id);
          // A person has answered: nothing more is sent to them. An automatic reply or a
          // delivery failure is not an answer and leaves a follow-up as it was.
          if (
            classifyReply({ subject: m.subject, body: m.bodyText, fromEmail: m.fromEmail }).kind ===
            'REPLY'
          ) {
            await cancelForReply(this.prisma, {
              userId,
              outreachId: thread?.id ?? null,
              companyId,
            });
          }
        }
      } catch (error) {
        // Already kept from an earlier look: exactly what a repeat is meant to find.
        if (!isUniqueViolation(error)) throw error;
      }
    }

    await this.prisma.connectedAccount.update({
      where: { id: account.id },
      data: {
        lastSyncedAt: now,
        syncCursor: now.toISOString(),
        lastError: null,
        lastErrorAt: null,
      },
    });

    return {
      outcome: 'DONE',
      result: {
        fetched: found.size,
        stored,
        replies: newReplyIds.length,
        threads: byThread.size,
        domains: domains.length,
      },
      newReplyIds,
    };
  }

  /** Companies whose mail is worth looking for: ones the student has written to or is applying to. */
  private async trackedCompanies(userId: string): Promise<{ id: string; domain: string }[]> {
    const [sent, applied] = await Promise.all([
      this.prisma.outreach.findMany({
        where: { userId, sentAt: { not: null }, companyId: { not: null } },
        select: { companyId: true },
        distinct: ['companyId'],
      }),
      this.prisma.application.findMany({
        where: { userId, isArchived: false, stage: { notIn: [...TERMINAL_STAGES] } },
        select: { opportunity: { select: { companyId: true } } },
      }),
    ]);
    const ids = new Set<string>([
      ...sent.flatMap((o) => (o.companyId ? [o.companyId] : [])),
      ...applied.map((a) => a.opportunity.companyId),
    ]);
    if (ids.size === 0) return [];
    const companies = await this.prisma.company.findMany({
      where: { userId, id: { in: [...ids] }, isArchived: false, domain: { not: null } },
      select: { id: true, domain: true },
    });
    return companies.flatMap((c) =>
      c.domain ? [{ id: c.id, domain: c.domain.toLowerCase() }] : [],
    );
  }

  /** The one open application at a company, or null when there are none or several. */
  private async onlyApplication(userId: string, companyId: string): Promise<string | null> {
    const open = await this.prisma.application.findMany({
      where: {
        userId,
        isArchived: false,
        stage: { notIn: [...TERMINAL_STAGES] },
        opportunity: { companyId },
      },
      select: { id: true },
      take: 2,
    });
    return open.length === 1 ? (open[0]?.id ?? null) : null;
  }

  /**
   * Records what went wrong on the account in a sentence (FR-036). A revoked permission
   * ends here and asks for a reconnect; a transient failure is handed back to be retried.
   */
  private async failed(
    account: ConnectedAccount,
    error: unknown,
    isLastAttempt: boolean,
  ): Promise<MailSyncOutcome> {
    const failure = asInboxError(error, account.provider);
    const at = this.now();
    await this.prisma.connectedAccount.update({
      where: { id: account.id },
      data: {
        lastError: failure.userMessage,
        lastErrorAt: at,
        ...(failure.kind === 'AUTH' ? { status: 'EXPIRED' as const } : {}),
      },
    });

    const final = !failure.retryable || isLastAttempt;
    if (final && !account.lastError) {
      // Once per run of failures, not once per attempt.
      await this.prisma.notification.create({
        data: {
          userId: account.userId,
          title: 'ColdPrep could not check your inbox',
          body: failure.userMessage,
          href: '/inbox',
        },
      });
    }
    return final
      ? { outcome: 'FAILED', message: failure.userMessage }
      : { outcome: 'RETRY', error: failure };
  }
}
