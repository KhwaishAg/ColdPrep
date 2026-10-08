import { randomBytes } from 'node:crypto';
import type { MailAttachment, ProviderMailInput } from './types';

/**
 * A plain-text email as RFC 5322 text, for providers that take the raw message.
 *
 * Two things matter here beyond getting the format right. Header values never carry a
 * line break, so a subject or a name cannot add a header (header injection). And the
 * body is encoded, so any language survives and no line can be mistaken for a header.
 */
const ADDRESS = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\]+$/;

export function isValidAddress(address: string): boolean {
  return address.length <= 254 && ADDRESS.test(address);
}

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

/** RFC 2047 for anything outside printable ASCII. */
function encodeHeader(value: string): string {
  const v = oneLine(value);
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;
}

function formatAddress(email: string, name: string | null): string {
  const n = name ? oneLine(name) : '';
  if (!n) return email;
  const plain = /^[\x20-\x7e]*$/.test(n) ? `"${n.replace(/["\\]/g, '')}"` : encodeHeader(n);
  return `${plain} <${email}>`;
}

const wrap76 = (b64: string): string => b64.replace(/.{1,76}/g, '$&\r\n').trimEnd();

/** The name in both forms mail programs read: plain ASCII, and RFC 5987 for the rest. */
function dispositionName(fileName: string): string {
  const name = oneLine(fileName);
  const ascii = [...name]
    .map((c) => (c >= ' ' && c <= '~' && c !== '"' && c !== '\\' ? c : '_'))
    .join('');
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function attachmentPart(a: MailAttachment): string {
  const ascii = dispositionName(a.fileName).match(/filename="([^"]*)"/)?.[1] ?? 'attachment';
  return [
    `Content-Type: ${oneLine(a.mimeType)}; name="${ascii}"`,
    `Content-Disposition: attachment; ${dispositionName(a.fileName)}`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(a.content.toString('base64')),
  ].join('\r\n');
}

/** A Message-ID without its brackets, or null when it is not a plain id (nothing odd goes in a header). */
function cleanId(id: string | null | undefined): string | null {
  const bare = id?.trim().replace(/^<|>$/g, '') ?? '';
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/.test(bare) ? bare : null;
}

export function buildMime(input: ProviderMailInput): string {
  const body = wrap76(
    Buffer.from(input.bodyText.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64'),
  );
  const top = [
    `From: ${formatAddress(input.fromEmail, input.fromName)}`,
    `To: ${input.to.map(oneLine).join(', ')}`,
    `Subject: ${encodeHeader(input.subject)}`,
    'MIME-Version: 1.0',
  ];
  const id = cleanId(input.messageId);
  if (id) top.push(`Message-ID: <${id}>`);
  const replyTo = cleanId(input.thread?.inReplyTo);
  if (replyTo) top.push(`In-Reply-To: <${replyTo}>`, `References: <${replyTo}>`);
  const attachments = input.attachments ?? [];
  if (attachments.length === 0) {
    return [
      ...top,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      body,
      '',
    ].join('\r\n');
  }

  // The boundary is random and never appears in base64 text, so no part can end early.
  const boundary = `coldprep-${randomBytes(12).toString('hex')}`;
  return [
    ...top,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    body,
    ...attachments.flatMap((a) => [`--${boundary}`, attachmentPart(a)]),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

export const base64Url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
