import { bearer, ensureOk, providerRequest, type HttpOptions } from '../http';
import {
  asInboxError,
  atDomain,
  clipBody,
  htmlToText,
  type InboundMail,
  type MailReader,
} from './reader';

const GRAPH = 'https://graph.microsoft.com/v1.0/me';
const SELECT =
  'id,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime,body';

interface GraphAddress {
  emailAddress?: { address?: string; name?: string };
}
interface GraphMessage {
  id: string;
  conversationId?: string;
  subject?: string;
  from?: GraphAddress;
  toRecipients?: GraphAddress[];
  ccRecipients?: GraphAddress[];
  receivedDateTime?: string;
  sentDateTime?: string;
  body?: { contentType?: string; content?: string };
}

const addresses = (list: GraphAddress[] | undefined): string[] =>
  (list ?? []).map((a) => a.emailAddress?.address?.toLowerCase() ?? '').filter(Boolean);

function toInbound(m: GraphMessage): InboundMail {
  const raw = m.body?.content ?? '';
  const text = m.body?.contentType?.toLowerCase() === 'html' ? htmlToText(raw) : raw;
  const date = new Date(m.receivedDateTime ?? m.sentDateTime ?? Date.now());
  return {
    providerMessageId: m.id,
    providerThreadId: m.conversationId ?? m.id,
    subject: m.subject ?? '',
    fromEmail: m.from?.emailAddress?.address?.toLowerCase() ?? '',
    fromName: m.from?.emailAddress?.name ?? null,
    toEmails: addresses(m.toRecipients),
    ccEmails: addresses(m.ccRecipients),
    sentAt: Number.isNaN(date.getTime()) ? new Date() : date,
    bodyText: clipBody(text.trim()),
  };
}

const PAGE = 100;

/**
 * Outlook through Graph, read only (`Mail.Read`). Conversations are fetched by their id.
 * Mail from named domains is read in pages of recent mail and filtered here, because Graph
 * cannot filter on the end of an address; only what matches is ever kept.
 */
export class GraphReader implements MailReader {
  readonly provider = 'MICROSOFT' as const;

  constructor(private readonly http: HttpOptions = {}) {}

  private async get<T>(accessToken: string, url: string): Promise<T> {
    try {
      const res = await providerRequest(
        'MICROSOFT',
        url,
        {
          headers: {
            ...bearer(accessToken),
            Accept: 'application/json',
            // Plain text where Outlook can give it.
            Prefer: 'outlook.body-content-type="text"',
          },
        },
        this.http,
      );
      await ensureOk('MICROSOFT', res);
      return (await res.json()) as T;
    } catch (error) {
      throw asInboxError(error, 'MICROSOFT');
    }
  }

  async threadMessages(accessToken: string, threadId: string): Promise<InboundMail[]> {
    const filter = `conversationId eq '${threadId.replace(/'/g, "''")}'`;
    const page = await this.get<{ value?: GraphMessage[] }>(
      accessToken,
      `${GRAPH}/messages?$filter=${encodeURIComponent(filter)}&$select=${SELECT}&$top=50`,
    );
    return (page.value ?? [])
      .map(toInbound)
      .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  }

  async fromDomains(
    accessToken: string,
    domains: readonly string[],
    since: Date,
  ): Promise<InboundMail[]> {
    const wanted = [...new Set(domains.map((d) => d.toLowerCase()))];
    const found: InboundMail[] = [];
    let url: string | undefined =
      `${GRAPH}/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since.toISOString()}`)}` +
      `&$orderby=receivedDateTime desc&$select=${SELECT}&$top=${PAGE}`;
    // At most a few pages of recent mail: a sync is a look, not an export.
    for (let pages = 0; url && pages < 5; pages += 1) {
      const page: { value?: GraphMessage[]; '@odata.nextLink'?: string } = await this.get(
        accessToken,
        url,
      );
      for (const m of page.value ?? []) {
        const mail = toInbound(m);
        if (atDomain(mail.fromEmail, wanted)) found.push(mail);
      }
      url = page['@odata.nextLink'];
    }
    return found.sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  }
}
