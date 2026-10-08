import { createHash } from 'node:crypto';
import { loadDraftSource, type ConnectedAccount, type PrismaClient } from '@coldprep/db';
import {
  attachmentSendProblem,
  blocking,
  buildDraftContext,
  checkDraft,
  sendLimitReason,
} from '@coldprep/shared';
import { ProviderError, type ProviderName } from './errors';
import { isValidAddress } from './mail/mime';
import { MailSendError, type MailAttachment, type MailProvider } from './mail/types';
import type { TokenManager } from './tokens';

export type MailRegistry = Partial<Record<ProviderName, MailProvider>>;

/**
 * What one attempt came to. The consumer turns `RETRY` into a retry with backoff and
 * `FAILED` into a final failure; `SENT` and `SKIPPED` are both a finished job.
 */
export type MailOutcome =
  | {
      readonly outcome: 'SENT';
      readonly providerMessageId: string;
      readonly providerThreadId: string;
    }
  | { readonly outcome: 'SKIPPED'; readonly reason: string }
  | { readonly outcome: 'RETRY'; readonly error: ProviderError }
  | { readonly outcome: 'FAILED'; readonly message: string; readonly mayHaveSent: boolean };

export const sendKey = (outreachId: string, version: number, bodyHash: string): string =>
  createHash('sha256').update(`${outreachId}:${version}:${bodyHash}`).digest('hex');

/**
 * What a confirmation is tied to. `attachments` is the signature of the files attached
 * (see `attachmentSignature`), so adding or swapping a file after confirming needs a new
 * confirmation. With no files the hash is what it always was.
 */
export const hashDraft = (to: string, subject: string, body: string, attachments = ''): string =>
  createHash('sha256')
    .update(`${to}\n${subject}\n${body}${attachments ? `\n${attachments}` : ''}`)
    .digest('hex');

/** Where the bytes of an attachment are read from, at the moment of sending. */
export interface AttachmentReader {
  read(key: string): Promise<Buffer>;
}

/**
 * Sends one approved email through the connected account (FR-027, FR-029, SRS 7).
 *
 * The rules it keeps, in the order they matter:
 *
 *   1. It only ever sends what was accepted for sending. The outreach has to be
 *      QUEUED under the idempotency key it was queued with, so a duplicate job, a
 *      retry after success, or a send nobody confirmed finds nothing to do.
 *   2. It checks again, at the last moment, everything the screen checked: the draft
 *      against the facts, the recipient's address, the daily cap, the connection.
 *   3. **A failure is never recorded as a send.** A clear refusal leaves the email
 *      unsent and safe to try again. An unclear failure (the request went out and no
 *      answer came back) is recorded as exactly that, and nothing retries it on its
 *      own, because sending twice to someone who never asked to hear from you is
 *      worse than asking the student to look in their Sent folder.
 *   4. A success is recorded with the provider's own message and thread ids, written
 *      with the outreach in one step, and audited. Neither the body nor a token is.
 */
export class MailSendRunner {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly tokens: TokenManager,
    private readonly mail: MailRegistry,
    private readonly now: () => Date = () => new Date(),
    private readonly files: AttachmentReader | null = null,
  ) {}

  async send(args: {
    userId: string;
    outreachId: string;
    idempotencyKey: string;
    isLastAttempt: boolean;
  }): Promise<MailOutcome> {
    const { userId, outreachId, idempotencyKey } = args;

    const outreach = await this.prisma.outreach.findFirst({
      where: { id: outreachId, userId },
      include: {
        contact: { select: { email: true, name: true } },
        company: { select: { name: true } },
        drafts: { orderBy: { version: 'desc' }, take: 1 },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!outreach) return { outcome: 'SKIPPED', reason: 'The draft no longer exists.' };
    if (outreach.status === 'SENT') {
      return { outcome: 'SKIPPED', reason: 'That email was already sent.' };
    }
    if (outreach.status !== 'QUEUED' || outreach.sendIdempotencyKey !== idempotencyKey) {
      return { outcome: 'SKIPPED', reason: 'That send is no longer waiting.' };
    }
    const draft = outreach.drafts[0];
    const to = outreach.contact?.email?.trim() ?? '';

    // ---- the last look ---------------------------------------------------------
    if (!draft) return this.refuse(outreach, 'There is nothing to send.');
    if (!isValidAddress(to)) {
      return this.refuse(
        outreach,
        'The recipient has no valid email address. Add one on the company page.',
      );
    }
    const loaded = await loadDraftSource(this.prisma, userId, {
      opportunityId: outreach.opportunityId,
      companyId: outreach.companyId,
      contactId: outreach.contactId,
      guidance: outreach.guidance,
    });
    if (loaded.ok) {
      const problems = blocking(checkDraft(draft, buildDraftContext(loaded.source)));
      if (problems.length > 0) {
        return this.refuse(
          outreach,
          `Fix before sending: ${problems[0]?.message ?? 'a claim is not in your profile.'}`,
        );
      }
    }
    const since = (ms: number) => new Date(this.now().getTime() - ms);
    const [sentToday, sentLastMinute] = await Promise.all([
      this.prisma.outreach.count({
        where: { userId, sentAt: { gte: since(86_400_000) }, id: { not: outreach.id } },
      }),
      this.prisma.outreach.count({
        where: { userId, sentAt: { gte: since(60_000) }, id: { not: outreach.id } },
      }),
    ]);
    const limit = sendLimitReason({ sentToday, sentLastMinute });
    if (limit) return this.refuse(outreach, limit);

    const account = outreach.connectedAccountId
      ? await this.prisma.connectedAccount.findFirst({
          where: { id: outreach.connectedAccountId, userId },
        })
      : null;
    if (!account || account.status !== 'CONNECTED' || !account.capabilities.includes('MAIL_SEND')) {
      return this.refuse(
        outreach,
        'Your email is not connected. Connect it in Settings, then try again.',
      );
    }
    const provider = this.mail[account.provider];
    if (!provider) {
      return this.refuse(
        outreach,
        new ProviderError(account.provider, 'CONFIG', undefined, 'email').userMessage,
      );
    }

    // ---- the files --------------------------------------------------------------
    // Read now, not earlier, so what goes is what is stored at this moment. Anything that
    // cannot be read or does not match what was confirmed stops the send before it starts.
    const sizeProblem = attachmentSendProblem(outreach.attachments, account.provider);
    if (sizeProblem) return this.refuse(outreach, sizeProblem);
    const attachments: MailAttachment[] = [];
    for (const file of outreach.attachments) {
      let content: Buffer;
      try {
        if (!this.files) throw new Error('no reader');
        content = await this.files.read(file.storageKey);
      } catch {
        return this.refuse(
          outreach,
          `ColdPrep could not read the attachment ${file.fileName}. Remove it and add it again, then try sending.`,
        );
      }
      if (content.length !== file.sizeBytes) {
        return this.refuse(
          outreach,
          `The attachment ${file.fileName} has changed since you added it. Remove it and add it again.`,
        );
      }
      attachments.push({ fileName: file.fileName, mimeType: file.mimeType, content });
    }

    // ---- the send --------------------------------------------------------------
    try {
      const accessToken = await this.tokens
        .accessTokenFor(account.id, userId)
        .catch((e: unknown) => {
          throw MailSendError.beforeSend(e, account.provider);
        });
      const result = await provider.send(accessToken, {
        fromEmail: account.accountEmail,
        fromName: account.displayName,
        to: [to],
        subject: draft.subject,
        bodyText: draft.body,
        ...(attachments.length > 0 ? { attachments } : {}),
      });
      await this.recordSent(userId, outreach, draft, account, to, result, attachments.length);
      return {
        outcome: 'SENT',
        providerMessageId: result.providerMessageId,
        providerThreadId: result.providerThreadId,
      };
    } catch (error) {
      const failure =
        error instanceof MailSendError ? error : MailSendError.fromRequest(error, account.provider);

      // A rate limit means the provider did not take it: safe to try again shortly.
      if (failure.outcome === 'NOT_SENT' && failure.kind === 'RATE_LIMIT' && !args.isLastAttempt) {
        return { outcome: 'RETRY', error: failure };
      }
      if (failure.kind === 'AUTH') {
        await this.prisma.connectedAccount.update({
          where: { id: account.id },
          data: { status: 'EXPIRED', lastError: failure.userMessage, lastErrorAt: this.now() },
        });
      }
      const mayHaveSent = failure.outcome === 'UNKNOWN';
      await this.fail(outreach, failure.userMessage, mayHaveSent, account.provider);
      return { outcome: 'FAILED', message: failure.userMessage, mayHaveSent };
    }
  }

  // ---- recording ----------------------------------------------------------------

  private async recordSent(
    userId: string,
    outreach: {
      id: string;
      applicationId: string | null;
      opportunityId: string | null;
      companyId: string | null;
    },
    draft: { subject: string; body: string; version: number },
    account: ConnectedAccount,
    to: string,
    result: { providerMessageId: string; providerThreadId: string; sentAt: Date },
    attachmentCount: number,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.outreach.update({
        where: { id: outreach.id },
        data: {
          status: 'SENT',
          sentAt: result.sentAt,
          providerThreadId: result.providerThreadId,
          connectedAccountId: account.id,
          lastError: null,
        },
      });
      await tx.emailMessage.create({
        data: {
          userId,
          outreachId: outreach.id,
          connectedAccountId: account.id,
          direction: 'OUTBOUND',
          provider: account.provider,
          providerMessageId: result.providerMessageId,
          providerThreadId: result.providerThreadId,
          subject: draft.subject,
          fromEmail: account.accountEmail,
          fromName: account.displayName,
          toEmails: [to],
          ccEmails: [],
          bodyPreview: draft.body.replace(/\s+/g, ' ').trim().slice(0, 200),
          // The body is kept: it is the student's own email, and the thread needs it (NFR-008).
          bodyText: draft.body,
          sentAt: result.sentAt,
        },
      });

      // The role's application, if there is one, has been contacted.
      const application = outreach.applicationId
        ? await tx.application.findFirst({ where: { id: outreach.applicationId, userId } })
        : outreach.opportunityId
          ? await tx.application.findFirst({
              where: { userId, opportunityId: outreach.opportunityId, isArchived: false },
              orderBy: { createdAt: 'desc' },
            })
          : null;
      if (application) {
        const advance = application.stage === 'DISCOVERED' || application.stage === 'SAVED';
        await tx.applicationEvent.create({
          data: {
            userId,
            applicationId: application.id,
            type: 'OUTREACH_SENT',
            fromStage: advance ? application.stage : null,
            toStage: advance ? 'CONTACTED' : null,
            summary: 'Cold email sent',
            // Ids, never the text of the email (NFR-013).
            metadata: { outreachId: outreach.id, providerThreadId: result.providerThreadId },
            occurredAt: result.sentAt,
            source: 'SYSTEM',
          },
        });
        await tx.application.update({
          where: { id: application.id },
          data: {
            lastActivityAt: result.sentAt,
            ...(advance
              ? {
                  stage: 'CONTACTED' as const,
                  outcome: 'IN_PROGRESS' as const,
                  appliedAt: application.appliedAt ?? result.sentAt,
                }
              : {}),
          },
        });
        await tx.outreach.update({
          where: { id: outreach.id },
          data: { applicationId: application.id },
        });
      }

      await tx.auditEvent.create({
        data: {
          userId,
          action: 'EMAIL_SENT',
          entityType: 'Outreach',
          entityId: outreach.id,
          // Who it went to by domain only, and which version. Never the address or the text.
          metadata: {
            provider: account.provider,
            version: draft.version,
            toDomain: to.split('@')[1] ?? null,
            providerMessageId: result.providerMessageId,
            // How many files went, never their names or contents.
            attachments: attachmentCount,
          },
        },
      });
    });
  }

  /** A send that could not go ahead and has not reached the provider. */
  private async refuse(
    outreach: { id: string; userId: string },
    message: string,
  ): Promise<MailOutcome> {
    await this.fail(outreach, message, false, null);
    return { outcome: 'FAILED', message, mayHaveSent: false };
  }

  private async fail(
    outreach: { id: string; userId: string },
    message: string,
    mayHaveSent: boolean,
    provider: ProviderName | null,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.outreach.update({
        where: { id: outreach.id },
        data: {
          status: 'DELIVERY_FAILED',
          lastError: message,
          // Released, so the student can try again with a fresh key once they have looked.
          sendIdempotencyKey: null,
        },
      }),
      this.prisma.auditEvent.create({
        data: {
          userId: outreach.userId,
          action: 'EMAIL_SEND_FAILED',
          entityType: 'Outreach',
          entityId: outreach.id,
          metadata: { provider, mayHaveSent },
        },
      }),
      this.prisma.notification.create({
        data: {
          userId: outreach.userId,
          title: mayHaveSent ? 'Check whether your email went' : 'Your email was not sent',
          body: message,
          href: `/off-campus/outreach/${outreach.id}`,
        },
      }),
    ]);
  }
}
