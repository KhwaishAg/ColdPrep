import { bearer, ensureOk, providerRequest, type HttpOptions } from '../http';
import { isValidAddress } from './mime';
import {
  MailSendError,
  type MailAttachment,
  type MailProvider,
  type ProviderMailInput,
  type ProviderMailResult,
} from './types';

const GRAPH = 'https://graph.microsoft.com/v1.0/me';

const fileAttachment = (a: MailAttachment) => ({
  '@odata.type': '#microsoft.graph.fileAttachment',
  name: a.fileName,
  contentType: a.mimeType,
  contentBytes: a.content.toString('base64'),
});

/**
 * Outlook and Microsoft 365, through Graph with the `Mail.Send` permission only.
 *
 * `sendMail` returns no message id, and a send must be recorded with one (FR-027), so
 * a message is created first and then sent. Creating one sends nothing, so a failure
 * there is always a clear no; only the send itself can leave the outcome unknown.
 *
 * A follow-up is created as a reply to the email it follows, so Outlook puts it in the same
 * conversation, and its recipient is set to the person it was sent to (a reply to one's own
 * sent email would otherwise be addressed to oneself).
 */
export class GraphMail implements MailProvider {
  readonly provider = 'MICROSOFT' as const;

  constructor(private readonly http: HttpOptions = {}) {}

  async send(accessToken: string, input: ProviderMailInput): Promise<ProviderMailResult> {
    if (input.to.length === 0 || !input.to.every(isValidAddress)) {
      throw new MailSendError('MICROSOFT', 'CLIENT', 'NOT_SENT', 400);
    }
    const headers = { ...bearer(accessToken), 'Content-Type': 'application/json' };
    const files = input.attachments ?? [];
    const http: HttpOptions =
      files.length > 0 ? { ...this.http, timeoutMs: this.http.timeoutMs ?? 60_000 } : this.http;
    const subject = input.subject.replace(/[\r\n]+/g, ' ').trim();
    const toRecipients = input.to.map((address) => ({ emailAddress: { address } }));
    const replyTo = input.thread?.replyToProviderMessageId;

    let created: { id?: string; conversationId?: string };
    try {
      if (replyTo) {
        const reply = await providerRequest(
          'MICROSOFT',
          `${GRAPH}/messages/${encodeURIComponent(replyTo)}/createReply`,
          { method: 'POST', headers, body: '{}' },
          http,
        );
        await ensureOk('MICROSOFT', reply);
        created = (await reply.json()) as typeof created;
        if (!created.id) throw new MailSendError('MICROSOFT', 'SERVER', 'NOT_SENT', reply.status);
        const id = encodeURIComponent(created.id);
        const patched = await providerRequest(
          'MICROSOFT',
          `${GRAPH}/messages/${id}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              subject,
              body: { contentType: 'Text', content: input.bodyText },
              toRecipients,
            }),
          },
          http,
        );
        await ensureOk('MICROSOFT', patched);
        for (const file of files) {
          const added = await providerRequest(
            'MICROSOFT',
            `${GRAPH}/messages/${id}/attachments`,
            { method: 'POST', headers, body: JSON.stringify(fileAttachment(file)) },
            http,
          );
          await ensureOk('MICROSOFT', added);
        }
      } else {
        const res = await providerRequest(
          'MICROSOFT',
          `${GRAPH}/messages`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              subject,
              body: { contentType: 'Text', content: input.bodyText },
              toRecipients,
              ...(files.length > 0 ? { attachments: files.map(fileAttachment) } : {}),
            }),
          },
          http,
        );
        await ensureOk('MICROSOFT', res);
        created = (await res.json()) as typeof created;
        if (!created.id) throw new MailSendError('MICROSOFT', 'SERVER', 'NOT_SENT', res.status);
      }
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
