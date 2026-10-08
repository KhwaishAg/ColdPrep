import { describe, expect, it } from 'vitest';
import { GoogleOAuth } from './oauth/google';
import { MicrosoftOAuth } from './oauth/microsoft';
import { GmailReader } from './mail/gmail-reader';
import { GraphReader } from './mail/graph-reader';
import {
  atDomain,
  clipBody,
  htmlToText,
  parseAddress,
  parseAddressList,
  MAX_BODY_CHARS,
} from './mail/reader';
import { ProviderError } from './errors';

interface Recorded {
  url: string;
  headers: Record<string, string>;
}

function fakeFetch(...responses: ({ status?: number; json?: unknown } | 'throw')[]) {
  const calls: Recorded[] = [];
  const impl = ((url: string, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      headers: Object.fromEntries(new Headers(init.headers).entries()),
    });
    const next = responses.shift() ?? { status: 200, json: {} };
    if (next === 'throw') return Promise.reject(new Error('socket hang up'));
    return Promise.resolve(
      new Response(JSON.stringify(next.json ?? {}), { status: next.status ?? 200 }),
    );
  }) as typeof fetch;
  return { calls, http: { fetchImpl: impl } };
}

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
const config = { clientId: 'cid', clientSecret: 'sec', redirectUri: 'http://localhost/cb' };

describe('the read permission (SRS 6.2)', () => {
  it('Google asks for read-only, and never for anything that can change or send mail', () => {
    const scope =
      new URL(new GoogleOAuth(config).authorizationUrl('S', ['MAIL_READ'])).searchParams.get(
        'scope',
      ) ?? '';
    expect(scope).toContain('https://www.googleapis.com/auth/gmail.readonly');
    expect(scope).not.toMatch(/gmail\.(send|modify|compose|insert|settings)|mail\.google\.com/);
    expect(scope).not.toContain('calendar');
  });

  it('Microsoft asks for Mail.Read and not Mail.ReadWrite', () => {
    const tenant = { ...config, tenantId: 'common' };
    const scope =
      new URL(new MicrosoftOAuth(tenant).authorizationUrl('S', ['MAIL_READ'])).searchParams.get(
        'scope',
      ) ?? '';
    expect(scope).toContain('https://graph.microsoft.com/Mail.Read');
    expect(scope).not.toMatch(/ReadWrite|Mail\.Send/);
  });

  it('the permissions are asked for together when more than one is held', () => {
    const scope =
      new URL(
        new GoogleOAuth(config).authorizationUrl('S', ['MAIL_READ', 'MAIL_SEND']),
      ).searchParams.get('scope') ?? '';
    expect(scope).toContain('gmail.readonly');
    expect(scope).toContain('gmail.send');
  });
});

describe('reading an address and a message', () => {
  it('takes a name and an address apart, and lists without splitting a quoted comma', () => {
    expect(parseAddress('Priya Nair <Priya@XYZ.ai>')).toEqual({
      email: 'priya@xyz.ai',
      name: 'Priya Nair',
    });
    expect(parseAddress('"Nair, Priya" <p@xyz.ai>')).toEqual({
      email: 'p@xyz.ai',
      name: 'Nair, Priya',
    });
    expect(parseAddress('plain@xyz.ai')).toEqual({ email: 'plain@xyz.ai', name: null });
    expect(parseAddressList('"Nair, Priya" <p@xyz.ai>, Dev <d@xyz.ai>')).toEqual([
      'p@xyz.ai',
      'd@xyz.ai',
    ]);
    expect(parseAddressList(undefined)).toEqual([]);
  });

  it('reduces HTML to its text, without scripts, styles or markup', () => {
    const text = htmlToText(
      '<style>p{color:red}</style><p>Hello&nbsp;Asha,</p><script>steal()</script><p>We&#39;d like a call &amp; a chat.</p>',
    );
    expect(text).toContain('Hello Asha,');
    expect(text).toContain("We'd like a call & a chat.");
    expect(text).not.toMatch(/steal|color|<p>/);
  });

  it('keeps only so much of a long message', () => {
    expect(clipBody('x'.repeat(MAX_BODY_CHARS + 500))).toHaveLength(MAX_BODY_CHARS);
  });

  it('matches a domain or a subdomain of it, and nothing that merely ends the same way', () => {
    expect(atDomain('a@xyz.ai', ['xyz.ai'])).toBe(true);
    expect(atDomain('a@mail.xyz.ai', ['xyz.ai'])).toBe(true);
    expect(atDomain('a@notxyz.ai', ['xyz.ai'])).toBe(false);
    expect(atDomain('a@xyz.ai.evil.example', ['xyz.ai'])).toBe(false);
  });
});

describe('Gmail, reading', () => {
  const message = (
    id: string,
    thread: string,
    when: number,
    headers: Record<string, string>,
    payload = {},
  ) => ({
    id,
    threadId: thread,
    internalDate: String(when),
    payload: {
      mimeType: 'text/plain',
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
      body: { data: b64('Hello Asha') },
      ...payload,
    },
  });

  it('reads a conversation: headers, plain text, and oldest first', async () => {
    const f = fakeFetch({
      json: {
        messages: [
          message('m2', 't1', 2000, {
            From: 'Priya Nair <priya@xyz.ai>',
            To: 'asha@example.com',
            Subject: 'Re: Intern',
          }),
          message('m1', 't1', 1000, {
            From: 'Asha <asha@example.com>',
            To: 'priya@xyz.ai',
            Subject: 'Intern',
          }),
        ],
      },
    });
    const mails = await new GmailReader(f.http).threadMessages('tok', 't1');
    expect(f.calls[0]?.url).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/threads/t1?format=full',
    );
    expect(f.calls[0]?.headers.authorization).toBe('Bearer tok');
    expect(mails.map((m) => m.providerMessageId)).toEqual(['m1', 'm2']);
    expect(mails[1]).toMatchObject({
      providerThreadId: 't1',
      subject: 'Re: Intern',
      fromEmail: 'priya@xyz.ai',
      fromName: 'Priya Nair',
      toEmails: ['asha@example.com'],
      bodyText: 'Hello Asha',
    });
    expect(mails[1]?.sentAt.getTime()).toBe(2000);
  });

  it('prefers the plain text of a multipart message, falls back to HTML, and never reads a file', async () => {
    const multipart = message(
      'm1',
      't',
      1,
      { From: 'a@xyz.ai' },
      {
        mimeType: 'multipart/mixed',
        body: {},
        parts: [
          { mimeType: 'text/plain', body: { data: b64('The plain part') } },
          { mimeType: 'text/html', body: { data: b64('<p>The html part</p>') } },
          {
            mimeType: 'application/pdf',
            filename: 'offer.pdf',
            body: { data: b64('SECRET PDF BYTES') },
          },
        ],
      },
    );
    const htmlOnly = message(
      'm2',
      't',
      2,
      { From: 'a@xyz.ai' },
      {
        mimeType: 'multipart/alternative',
        body: {},
        parts: [{ mimeType: 'text/html', body: { data: b64('<div>Only <b>html</b> here</div>') } }],
      },
    );
    const f = fakeFetch({ json: { messages: [multipart, htmlOnly] } });
    const [one, two] = await new GmailReader(f.http).threadMessages('tok', 't');
    expect(one?.bodyText).toBe('The plain part');
    expect(one?.bodyText).not.toContain('SECRET');
    expect(two?.bodyText).toBe('Only html here');
  });

  it('searches for named domains only, since a time, and keeps only mail really from them', async () => {
    const f = fakeFetch(
      { json: { messages: [{ id: 'a' }, { id: 'b' }] } },
      { json: message('a', 'ta', 5, { From: 'Dev <dev@xyz.ai>', Subject: 'OA' }) },
      { json: message('b', 'tb', 6, { From: 'x@xyz.ai.attacker.example', Subject: 'Hi' }) },
    );
    const since = new Date('2026-10-01T00:00:00Z');
    const mails = await new GmailReader(f.http).fromDomains(
      'tok',
      ['xyz.ai', 'not a domain', 'abc.io'],
      since,
    );
    const q = new URL(f.calls[0]?.url ?? '').searchParams.get('q');
    expect(q).toBe(`from:(@xyz.ai OR @abc.io) after:${Math.floor(since.getTime() / 1000)}`);
    expect(mails.map((m) => m.providerMessageId)).toEqual(['a']);
  });

  it('never searches when there is nothing to look for', async () => {
    const f = fakeFetch();
    expect(await new GmailReader(f.http).fromDomains('tok', [], new Date())).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('says what went wrong in words about reading, not about sending', async () => {
    for (const [status, kind, words] of [
      [401, 'AUTH', /no longer lets ColdPrep read your replies/],
      [429, 'RATE_LIMIT', /limiting how often ColdPrep can check/],
      [503, 'SERVER', /ColdPrep will check your inbox again/],
    ] as const) {
      const f = fakeFetch({ status, json: {} });
      const error = await new GmailReader(f.http)
        .threadMessages('tok', 't')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as ProviderError).kind).toBe(kind);
      expect((error as ProviderError).userMessage).toMatch(words);
    }
    const lost = await new GmailReader(fakeFetch('throw').http)
      .threadMessages('tok', 't')
      .catch((e: unknown) => e);
    expect((lost as ProviderError).kind).toBe('NETWORK');
    expect((lost as ProviderError).retryable).toBe(true);
  });
});

describe('Outlook, reading', () => {
  const msg = (
    id: string,
    conversation: string,
    from: string,
    when: string,
    body = 'Hello',
    type = 'text',
  ) => ({
    id,
    conversationId: conversation,
    subject: 'Re: Intern',
    from: { emailAddress: { address: from, name: 'Priya' } },
    toRecipients: [{ emailAddress: { address: 'asha@outlook.example' } }],
    receivedDateTime: when,
    body: { contentType: type, content: body },
  });

  it('reads a conversation by its id, asking for plain text', async () => {
    const f = fakeFetch({
      json: {
        value: [
          msg('o2', "c'1", 'priya@xyz.ai', '2026-10-02T00:00:00Z'),
          msg('o1', "c'1", 'a@xyz.ai', '2026-10-01T00:00:00Z', '<p>Hi <b>there</b></p>', 'html'),
        ],
      },
    });
    const mails = await new GraphReader(f.http).threadMessages('tok', "c'1");
    const url = decodeURIComponent(f.calls[0]?.url ?? '');
    expect(url).toContain("$filter=conversationId eq 'c''1'");
    expect(f.calls[0]?.headers.prefer).toContain('text');
    expect(mails.map((m) => m.providerMessageId)).toEqual(['o1', 'o2']);
    expect(mails[0]?.bodyText).toBe('Hi there');
    expect(mails[1]).toMatchObject({
      fromEmail: 'priya@xyz.ai',
      toEmails: ['asha@outlook.example'],
    });
  });

  it('reads recent mail and keeps only what is from the named domains', async () => {
    const f = fakeFetch({
      json: {
        value: [
          msg('o1', 'c1', 'dev@xyz.ai', '2026-10-03T00:00:00Z'),
          msg('o2', 'c2', 'promo@shop.example', '2026-10-03T01:00:00Z'),
        ],
      },
    });
    const mails = await new GraphReader(f.http).fromDomains(
      'tok',
      ['xyz.ai'],
      new Date('2026-10-01T00:00:00Z'),
    );
    expect(decodeURIComponent(f.calls[0]?.url ?? '')).toContain(
      'receivedDateTime ge 2026-10-01T00:00:00.000Z',
    );
    expect(mails.map((m) => m.providerMessageId)).toEqual(['o1']);
  });

  it('follows a next page, but only a few', async () => {
    const page = (next: boolean) => ({
      json: {
        value: [],
        ...(next
          ? { '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/messages?page=2' }
          : {}),
      },
    });
    const f = fakeFetch(
      page(true),
      page(true),
      page(true),
      page(true),
      page(true),
      page(true),
      page(true),
    );
    await new GraphReader(f.http).fromDomains('tok', ['xyz.ai'], new Date());
    expect(f.calls).toHaveLength(5);
  });
});
