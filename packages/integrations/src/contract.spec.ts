import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The contract with Gmail and Microsoft Graph, kept honest (SRS 14: contract tests for the
 * adapters, where practical). The request and response shapes of each call are asserted in
 * `mail.spec.ts`, `mail-read.spec.ts` and `providers.spec.ts`, which stand a recorded provider in
 * for the network. This is the other half: the *set* of places ColdPrep may talk to, and the
 * permissions it may ask for. Anything outside it is a change to the contract, and has to be made
 * here, on purpose, in the same commit.
 */
const root = resolve(__dirname);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

const code = sources(root).map((file) => ({ file, text: readFileSync(file, 'utf8') }));

/** Every address written into an adapter, without what is in its path after the host. */
const addresses = [
  ...new Set(
    code.flatMap(({ text }) =>
      [...text.matchAll(/https:\/\/([a-z0-9.-]+)(\/[A-Za-z0-9._/${}()-]*)?/gi)].map((m) => m[0]),
    ),
  ),
]
  .filter((a) => !/example|localhost|\/\/cal\/|\/\/outlook\//.test(a))
  .sort();

const HOSTS = [
  'accounts.google.com',
  'gmail.googleapis.com',
  'graph.microsoft.com',
  'login.microsoftonline.com',
  'oauth2.googleapis.com',
  'openidconnect.googleapis.com',
  'www.googleapis.com',
];

describe('where the adapters may talk to (SRS 6.2, SRS 8.2)', () => {
  it('only to the providers themselves, over https', () => {
    expect(addresses.length).toBeGreaterThan(15);
    const hosts = [...new Set(addresses.map((a) => new URL(a.replace(/\$\{[^}]*\}?/g, 'x')).host))];
    expect(hosts.sort()).toEqual(HOSTS);
    expect(code.some(({ text }) => /http:\/\/(?!localhost|127\.0\.0\.1)[a-z]/i.test(text))).toBe(
      false,
    );
  });

  it('names exactly the calls ColdPrep makes, which are written down here', () => {
    const calls = addresses.filter(
      (a) =>
        !a.includes('/auth/') &&
        !a.includes('/Mail.') &&
        !a.includes('/User.') &&
        !a.includes('/Calendars.'),
    );
    expect(calls).toEqual([
      'https://accounts.google.com/o/oauth2/v2/auth',
      'https://gmail.googleapis.com/gmail/v1/users/me',
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send',
      'https://graph.microsoft.com/v1.0/me',
      'https://login.microsoftonline.com/${encodeURIComponent(this.config.tenantId)}/oauth2/v2.0',
      'https://oauth2.googleapis.com/revoke',
      'https://oauth2.googleapis.com/token',
      'https://openidconnect.googleapis.com/v1/userinfo',
      'https://www.googleapis.com/calendar/v3/calendars/primary',
    ]);
  });

  it('never puts a token in an address, where it would be logged', () => {
    for (const { file, text } of code) {
      expect(text, file).not.toMatch(/[?&]access_token=/);
      expect(text, file).not.toMatch(/[?&](refresh_)?token=\$\{/);
    }
  });
});

describe('what permission each capability asks for', () => {
  const scopes = [
    ...new Set(
      code.flatMap(({ text }) =>
        [
          ...text.matchAll(
            /'(https:\/\/(?:www\.googleapis\.com\/auth|graph\.microsoft\.com)\/[A-Za-z._]+)'/g,
          ),
        ].map((m) => m[1] as string),
      ),
    ),
  ].sort();

  it('are the narrowest that do the job: send, read-only, calendar events, and the identity scopes', () => {
    expect(scopes).toEqual([
      'https://graph.microsoft.com/Calendars.ReadWrite',
      'https://graph.microsoft.com/Mail.Read',
      'https://graph.microsoft.com/Mail.Send',
      'https://graph.microsoft.com/User.Read',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ]);
  });

  it('never asks for the whole mailbox, the whole calendar, or the ability to delete mail', () => {
    for (const { file, text } of code) {
      expect(text, file).not.toMatch(
        /mail\.google\.com\/|gmail\.modify|gmail\.compose|gmail\.insert|gmail\.settings/,
      );
      expect(text, file).not.toMatch(/Mail\.ReadWrite|MailboxSettings|Directory\.|Files\./);
      expect(text, file).not.toMatch(/auth\/calendar['"]|auth\/calendar\.readonly/);
    }
  });
});
