import { bearer, ensureOk, providerRequest, type HttpOptions } from '../http';
import { isValidAddress } from './mime';
import {
  MailSendError,
  type MailProvider,
  type ProviderMailInput,
  type ProviderMailResult,
} from './types';

const GRAPH = 'https://graph.microsoft.com/v1.0/me';

/**
 * Outlook and Microsoft 365, through Graph with the `Mail.Send` permission only.
 *
 * `sendMail` returns no message id, and a send must be recorded with one (FR-027), so
 * a message is created first and then sent. Creating one sends nothing, so a failure
 * there is always a clear no; only the send itself can leave the outcome unknown.
 */
export class GraphMail implements MailProvider {
  readonly provider = 'MICROSOFT' as const;

  constructor(private readonly http: HttpOptions = {}) {}

  async send(accessToken: string, input: ProviderMailInput): Promise<ProviderMailResult> {
    if (input.to.length === 0 || !input.to.every(isValidAddress)) {
      throw new MailSendError('MICROSOFT', 'CLIENT', 'NOT_SENT', 400);
    }
    const headers = { ...bearer(accessToken), 'Content-Type': 'application/json' };

    let created: { id?: string; conversationId?: string };
    try {
      const res = await providerRequest(
        'MICROSOFT',
        `${GRAPH}/messages`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            subject: input.subject.replace(/[\r\n]+/g, ' ').trim(),
            body: { contentType: 'Text', content: input.bodyText },
            toRecipients: input.to.map((address) => ({ emailAddress: { address } })),
            ...((input.attachments?.length ?? 0) > 0
              ? {
                  attachments: (input.attachments ?? []).map((a) => ({
                    '@odata.type': '#microsoft.graph.fileAttachment',
                    name: a.fileName,
                    contentType: a.mimeType,
                    contentBytes: a.content.toString('base64'),
                  })),
                }
              : {}),
          }),
        },
        (input.attachments?.length ?? 0) > 0
          ? { ...this.http, timeoutMs: this.http.timeoutMs ?? 60_000 }
          : this.http,
      );
      await ensureOk('MICROSOFT', res);
      created = (await res.json()) as typeof created;
      if (!created.id) throw new MailSendError('MICROSOFT', 'SERVER', 'NOT_SENT', res.status);
    } catch (error) {
      throw MailSendError.beforeSend(error, 'MICROSOFT');
    }

    try {
      const res = await providerRequest(
        'MICROSOFT',
        `${GRAPH}/messages/${encodeURIComponent(created.id as string)}/send`,
        { method: 'POST', headers },
        this.http,
      );
      await ensureOk('MICROSOFT', res);
    } catch (error) {
      throw MailSendError.fromRequest(error, 'MICROSOFT');
    }

    return {
      providerMessageId: created.id as string,
      providerThreadId: created.conversationId ?? (created.id as string),
      sentAt: new Date(),
    };
  }
}
