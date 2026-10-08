import { ProviderError, type ProviderName } from '../errors';

/**
 * Reading replies (FR-031, FR-032, NFR-008, NFR-014).
 *
 * A reader answers two narrow questions and nothing else: what is in these conversations
 * that ColdPrep started, and what has these companies' domains sent since a given time.
 * It never lists a mailbox, never reads by label or folder, and never changes or deletes
 * a message. Everything it returns is text from outside the system and is treated as data.
 */
export interface InboundMail {
  readonly providerMessageId: string;
  readonly providerThreadId: string;
  readonly subject: string;
  readonly fromEmail: string;
  readonly fromName: string | null;
  readonly toEmails: readonly string[];
  readonly ccEmails: readonly string[];
  readonly sentAt: Date;
  /** Plain text. HTML is reduced to its text, and long bodies are cut. */
  readonly bodyText: string;
}

export interface MailReader {
  readonly provider: ProviderName;
  /** Every message in these conversations, oldest first. */
  threadMessages(accessToken: string, threadId: string): Promise<InboundMail[]>;
  /** Messages received from these domains since `since`, whoever they were sent to. */
  fromDomains(accessToken: string, domains: readonly string[], since: Date): Promise<InboundMail[]>;
}

/** The most of a message that is kept: enough to read and to classify, not a whole archive. */
export const MAX_BODY_CHARS = 20_000;

/** A failure of a read, worded for reading and not for sending. */
export function asInboxError(error: unknown, provider: ProviderName): ProviderError {
  const e = error instanceof ProviderError ? error : new ProviderError(provider, 'NETWORK');
  return new ProviderError(provider, e.kind, e.status, 'inbox');
}

/** "Priya Nair <priya@xyz.ai>" into its name and address. */
export function parseAddress(value: string): { email: string; name: string | null } {
  const v = value.trim();
  const m = /^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/.exec(v);
  if (m?.[2]) return { email: m[2].trim().toLowerCase(), name: m[1]?.trim() || null };
  return { email: v.toLowerCase(), name: null };
}

/** A To or Cc header into addresses, without splitting on a comma inside a quoted name. */
export function parseAddressList(value: string | undefined): string[] {
  if (!value) return [];
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if (ch === ',' && !quoted) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts.map((p) => parseAddress(p).email).filter((a) => a.includes('@'));
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/** The text of an HTML message, with no markup, no scripts and no styles. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

export const clipBody = (text: string): string => text.slice(0, MAX_BODY_CHARS);

/** The domain part of an address, lowercased. */
export const domainOf = (email: string): string => (email.split('@')[1] ?? '').toLowerCase();

/** Whether an address is at one of these domains, or a subdomain of one. */
export function atDomain(email: string, domains: readonly string[]): boolean {
  const d = domainOf(email);
  return domains.some((x) => d === x || d.endsWith(`.${x}`));
}
