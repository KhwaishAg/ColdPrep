/**
 * The mail provider boundary (NFR-014, SRS 6.2).
 *
 * Gmail and Microsoft Graph implement this; the outreach domain only ever sees
 * this interface, so swapping or adding a provider does not reach into domain
 * logic. Implementations arrive in step 4.1 (send) and 4.2 (sync).
 *
 * Two rules the implementations must honour:
 *   - FR-029: a send carries an idempotency key and a failure never reports a
 *     successful send. When a provider's outcome is genuinely unknown, that is
 *     reported as unknown, not as sent.
 *   - NFR-008: a sync fetches only what the workflow needs. Not the mailbox.
 */

export interface SendEmailRequest {
  readonly to: readonly string[];
  readonly cc?: readonly string[];
  readonly subject: string;
  readonly bodyText: string;
  readonly bodyHtml?: string;
  /** Set when replying, so the provider threads it correctly. */
  readonly inReplyToMessageId?: string;
  readonly threadId?: string;
  /** FR-029. The provider-level deduplication key. */
  readonly idempotencyKey: string;
}

export interface SendEmailResult {
  readonly providerMessageId: string;
  readonly providerThreadId: string;
  readonly sentAt: Date;
}

export interface MailboxMessage {
  readonly providerMessageId: string;
  readonly providerThreadId: string;
  readonly subject: string | null;
  readonly fromEmail: string;
  readonly fromName: string | null;
  readonly toEmails: readonly string[];
  readonly ccEmails: readonly string[];
  /** A short snippet for the thread list. NFR-008: not the whole body. */
  readonly bodyPreview: string | null;
  readonly sentAt: Date;
  readonly receivedAt: Date | null;
  /** True when the provider marks it as a reply to something we sent. */
  readonly isReply: boolean;
}

export interface MailSyncRequest {
  /** FR-031: incremental cursor, so a sync never re-reads the whole mailbox. */
  readonly cursor: string | null;
  /** Only threads we started, by provider thread id. */
  readonly threadIds: readonly string[];
  readonly maxMessages: number;
}

export interface MailSyncResult {
  readonly messages: readonly MailboxMessage[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export interface MailProviderPort {
  readonly provider: 'GOOGLE' | 'MICROSOFT';

  /** FR-027. Throws `ProviderError` on failure; never reports a false send. */
  send(connectedAccountId: string, request: SendEmailRequest): Promise<SendEmailResult>;

  /** FR-031, FR-032. */
  sync(connectedAccountId: string, request: MailSyncRequest): Promise<MailSyncResult>;

  /** The address the connection belongs to, for Settings → Email Accounts. */
  describeAccount(
    connectedAccountId: string,
  ): Promise<{ email: string; displayName: string | null }>;
}

/** Injection token, so the domain depends on the interface and not a class. */
export const MAIL_PROVIDER_REGISTRY = 'MAIL_PROVIDER_REGISTRY';
