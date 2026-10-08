import { ProviderError, type ProviderErrorKind, type ProviderName } from '../errors';

/**
 * Sending one email through a connected account (FR-027, NFR-014).
 *
 * The send is the one place where a failure has two very different meanings, and
 * the whole design turns on telling them apart (FR-029):
 *
 *   NOT_SENT   the provider said no (not allowed, bad address, rate limited), or ColdPrep
 *              never reached it. Nothing went out, so trying again is safe.
 *   UNKNOWN    the request went out and no clear answer came back (a timeout, a 5xx).
 *              The email may have been delivered. Trying again could send it twice, so
 *              nothing retries on its own and the student is told to check.
 *
 * An adapter never reports a send that did not happen, and never hides one that may have.
 */
/** A file that goes with the email. The bytes are read at the moment of sending. */
export interface MailAttachment {
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: Buffer;
}

/** Where in a conversation an email belongs: a follow-up goes in the thread it follows (FR-028). */
export interface MailThread {
  readonly providerThreadId: string;
  /** The RFC 5322 Message-ID of the email being followed up, for In-Reply-To and References. */
  readonly inReplyTo: string | null;
  /** The provider's own id for that email, for a provider that replies by message. */
  readonly replyToProviderMessageId: string | null;
}

export interface ProviderMailInput {
  readonly fromEmail: string;
  readonly fromName: string | null;
  readonly to: readonly string[];
  readonly subject: string;
  readonly bodyText: string;
  readonly attachments?: readonly MailAttachment[];
  /** The Message-ID header to give this email, so a follow-up can refer to it. */
  readonly messageId?: string;
  readonly thread?: MailThread;
}

export interface ProviderMailResult {
  readonly providerMessageId: string;
  readonly providerThreadId: string;
  readonly sentAt: Date;
}

export interface MailProvider {
  readonly provider: ProviderName;
  send(accessToken: string, input: ProviderMailInput): Promise<ProviderMailResult>;
}

export type SendOutcome = 'NOT_SENT' | 'UNKNOWN';

/** A failed send, with what the failure means for whether the email went. */
export class MailSendError extends ProviderError {
  constructor(
    provider: ProviderName,
    kind: ProviderErrorKind,
    readonly outcome: SendOutcome,
    status?: number,
  ) {
    super(provider, kind, status, 'email');
    this.name = 'MailSendError';
  }

  /**
   * Classifies a provider failure from a request that was sent. A rejection or an
   * authorisation failure is a clear no; an outage or a lost connection is not.
   */
  static fromRequest(error: unknown, provider: ProviderName): MailSendError {
    if (error instanceof MailSendError) return error;
    const e = error instanceof ProviderError ? error : new ProviderError(provider, 'NETWORK');
    const unknown = e.kind === 'SERVER' || e.kind === 'NETWORK';
    return new MailSendError(provider, e.kind, unknown ? 'UNKNOWN' : 'NOT_SENT', e.status);
  }

  /** A failure before anything could have been sent: always a clear no. */
  static beforeSend(error: unknown, provider: ProviderName): MailSendError {
    if (error instanceof MailSendError) return error;
    const e = error instanceof ProviderError ? error : new ProviderError(provider, 'NETWORK');
    return new MailSendError(provider, e.kind, 'NOT_SENT', e.status);
  }
}
