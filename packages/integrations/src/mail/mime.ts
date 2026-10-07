import type { ProviderMailInput } from './types';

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
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;
}

function formatAddress(email: string, name: string | null): string {
  const n = name ? oneLine(name) : '';
  if (!n) return email;
  // eslint-disable-next-line no-control-regex
  const plain = /^[\x20-\x7e]*$/.test(n) ? `"${n.replace(/["\\]/g, '')}"` : encodeHeader(n);
  return `${plain} <${email}>`;
}

export function buildMime(input: ProviderMailInput): string {
  const body = Buffer.from(input.bodyText.replace(/\r?\n/g, '\r\n'), 'utf8')
    .toString('base64')
    .replace(/.{1,76}/g, '$&\r\n')
    .trimEnd();
  return [
    `From: ${formatAddress(input.fromEmail, input.fromName)}`,
    `To: ${input.to.map(oneLine).join(', ')}`,
    `Subject: ${encodeHeader(input.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    body,
    '',
  ].join('\r\n');
}

export const base64Url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
