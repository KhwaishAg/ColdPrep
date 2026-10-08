import { bearer, ensureOk, providerRequest, type HttpOptions } from '../http';
import {
  asInboxError,
  atDomain,
  clipBody,
  htmlToText,
  parseAddress,
  parseAddressList,
  type InboundMail,
  type MailReader,
} from './reader';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: GmailPart[];
}
interface GmailMessage {
  id: string;
  threadId: string;
  internalDate?: string;
  payload?: GmailPart;
}

const decode = (data: string | undefined): string =>
  data ? Buffer.from(data, 'base64url').toString('utf8') : '';

/** The readable text of a message: its plain-text part, or its HTML reduced to text. */
function textOf(part: GmailPart | undefined): string {
  if (!part) return '';
  const plain: string[] = [];
  const html: string[] = [];
  const walk = (p: GmailPart): void => {
    // A file is never read; only the parts that are the message itself.
    if (p.filename) return;
    if (p.mimeType === 'text/plain') plain.push(decode(p.body?.data));
    else if (p.mimeType === 'text/html') html.push(decode(p.body?.data));
    for (const child of p.parts ?? []) walk(child);
  };
  walk(part);
  return plain.join('\n').trim() || htmlToText(html.join('\n'));
}

function toInbound(message: GmailMessage): InboundMail {
  const headers = new Map(
    (message.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value] as const),
  );
  const from = parseAddress(headers.get('from') ?? '');
  const date = message.internalDate ? new Date(Number(message.internalDate)) : new Date();
  return {
    providerMessageId: message.id,
    providerThreadId: message.threadId,
    subject: headers.get('subject') ?? '',
    fromEmail: from.email,
    fromName: from.name,
    toEmails: parseAddressList(headers.get('to')),
    ccEmails: parseAddressList(headers.get('cc')),
    sentAt: Number.isNaN(date.getTime()) ? new Date() : date,
    bodyText: clipBody(textOf(message.payload)),
  };
}

/** How many messages one search may bring back, so a busy domain cannot flood a sync. */
const SEARCH_LIMIT = 50;
/** How many domains go into one search. */
const DOMAINS_PER_SEARCH = 20;

/**
 * Gmail, read only, through the `gmail.readonly` scope. It reads the conversations ColdPrep
 * started and searches for mail from named domains; it never lists the mailbox, and it
 * never reads an attachment (a part with a file name is skipped).
 */
export class GmailReader implements MailReader {
  readonly provider = 'GOOGLE' as const;

  constructor(private readonly http: HttpOptions = {}) {}

  private async get<T>(accessToken: string, url: string): Promise<T> {
    try {
      const res = await providerRequest(
        'GOOGLE',
        url,
        { headers: { ...bearer(accessToken), Accept: 'application/json' } },
        this.http,
      );
      await ensureOk('GOOGLE', res);
      return (await res.json()) as T;
    } catch (error) {
      throw asInboxError(error, 'GOOGLE');
    }
  }

  async threadMessages(accessToken: string, threadId: string): Promise<InboundMail[]> {
    const thread = await this.get<{ messages?: GmailMessage[] }>(
      accessToken,
      `${API}/threads/${encodeURIComponent(threadId)}?format=full`,
    );
    return (thread.messages ?? [])
      .map(toInbound)
      .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  }

  async fromDomains(
    accessToken: string,
    domains: readonly string[],
    since: Date,
  ): Promise<InboundMail[]> {
    const wanted = [...new Set(domains.map((d) => d.toLowerCase()))].filter((d) =>
      /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d),
    );
    const found = new Map<string, InboundMail>();
    for (let i = 0; i < wanted.length; i += DOMAINS_PER_SEARCH) {
      const chunk = wanted.slice(i, i + DOMAINS_PER_SEARCH);
      const q = `from:(${chunk.map((d) => `@${d}`).join(' OR ')}) after:${Math.floor(since.getTime() / 1000)}`;
      const list = await this.get<{ messages?: { id: string }[] }>(
        accessToken,
        `${API}/messages?q=${encodeURIComponent(q)}&maxResults=${SEARCH_LIMIT}`,
      );
      for (const { id } of list.messages ?? []) {
        if (found.has(id)) continue;
        const message = await this.get<GmailMessage>(
          accessToken,
          `${API}/messages/${encodeURIComponent(id)}?format=full`,
        );
        const mail = toInbound(message);
        // The search is fuzzy about subdomains and forwards; keep only what is really from them.
        if (atDomain(mail.fromEmail, chunk)) found.set(id, mail);
      }
    }
    return [...found.values()].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  }
}
