import { bearer, ensureOk, providerRequest, type HttpOptions } from '../http';
import { base64Url, buildMime, isValidAddress } from './mime';
import {
  MailSendError,
  type MailProvider,
  type ProviderMailInput,
  type ProviderMailResult,
} from './types';

const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
/** Gmail's documented route for a message with files: the raw message is the body (up to 35 MB). */
const UPLOAD_URL =
  'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media';

/**
 * Gmail, through the REST API with the `gmail.send` scope only: it can send, and it
 * cannot read, list or delete anything in the mailbox.
 */
export class GmailMail implements MailProvider {
  readonly provider = 'GOOGLE' as const;

  constructor(private readonly http: HttpOptions = {}) {}

  async send(accessToken: string, input: ProviderMailInput): Promise<ProviderMailResult> {
    if (input.to.length === 0 || !input.to.every(isValidAddress)) {
      throw new MailSendError('GOOGLE', 'CLIENT', 'NOT_SENT', 400);
    }
    const withFiles = (input.attachments?.length ?? 0) > 0;
    const mime = buildMime(input);

    let response: Response;
    try {
      response = await providerRequest(
        'GOOGLE',
        withFiles ? UPLOAD_URL : SEND_URL,
        withFiles
          ? {
              method: 'POST',
              headers: { ...bearer(accessToken), 'Content-Type': 'message/rfc822' },
              body: mime,
            }
          : {
              method: 'POST',
              headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
              body: JSON.stringify({ raw: base64Url(mime) }),
            },
        // Files take longer to go up than a few lines of text.
        withFiles ? { ...this.http, timeoutMs: this.http.timeoutMs ?? 60_000 } : this.http,
      );
      await ensureOk('GOOGLE', response);
    } catch (error) {
      throw MailSendError.fromRequest(error, 'GOOGLE');
    }

    // A 2xx is Google saying it accepted the message. Without an id in it we cannot
    // record the send, but we also cannot say it did not happen.
    let body: { id?: string; threadId?: string } = {};
    try {
      body = (await response.json()) as typeof body;
    } catch {
      throw new MailSendError('GOOGLE', 'SERVER', 'UNKNOWN', response.status);
    }
    if (!body.id) throw new MailSendError('GOOGLE', 'SERVER', 'UNKNOWN', response.status);
    return {
      providerMessageId: body.id,
      providerThreadId: body.threadId ?? body.id,
      sentAt: new Date(),
    };
  }
}
