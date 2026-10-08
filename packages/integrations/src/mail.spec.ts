import { describe, expect, it } from 'vitest';
import { GoogleOAuth } from './oauth/google';
import { MicrosoftOAuth } from './oauth/microsoft';
import { GmailMail } from './mail/gmail';
import { GraphMail } from './mail/graph-mail';
import { buildMime, isValidAddress } from './mail/mime';
import { FakeMail } from './mail/fake';
import { MailSendError, type ProviderMailInput } from './mail/types';
import { ProviderError } from './errors';

const input: ProviderMailInput = {
  fromEmail: 'asha@example.com',
  fromName: 'Asha Rao',
  to: ['rahul@xyz.ai'],
  subject: 'ML Engineering Intern at XYZ AI',
  bodyText: 'Hi Rahul,\n\nI built DriftWatch.\n\nBest,\nAsha',
};

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function fakeFetch(...responses: ({ status?: number; json?: unknown } | 'throw')[]) {
  const calls: Recorded[] = [];
  const impl = ((url: string, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: init.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: String(init.body ?? ''),
    });
    const next = responses.shift() ?? { status: 200, json: {} };
    if (next === 'throw') return Promise.reject(new Error('socket hang up'));
    return Promise.resolve(
      new Response(JSON.stringify(next.json ?? {}), { status: next.status ?? 200 }),
    );
  }) as typeof fetch;
  return { calls, http: { fetchImpl: impl } };
}

const config = { clientId: 'cid', clientSecret: 'sec', redirectUri: 'http://localhost/cb' };

describe('asking only for what is needed (SRS 6.2)', () => {
  it('Google asks for the send permission alone beside the identity scopes, and only when mail is asked for', () => {
    const calendarOnly = new URL(new GoogleOAuth(config).authorizationUrl('S')).searchParams.get(
      'scope',
    );
    expect(calendarOnly).toContain('calendar.events');
    expect(calendarOnly).not.toContain('gmail');

    const mail =
      new URL(new GoogleOAuth(config).authorizationUrl('S', ['MAIL_SEND'])).searchParams.get(
        'scope',
      ) ?? '';
    expect(mail).toContain('https://www.googleapis.com/auth/gmail.send');
    expect(mail).not.toContain('calendar');
    // Never the scopes that read or manage the mailbox.
    expect(mail).not.toMatch(/gmail\.(readonly|modify|compose)|mail\.google\.com/);

    const both =
      new URL(
        new GoogleOAuth(config).authorizationUrl('S', ['CALENDAR', 'MAIL_SEND']),
      ).searchParams.get('scope') ?? '';
    expect(both).toContain('calendar.events');
    expect(both).toContain('gmail.send');
  });

  it('Microsoft asks for Mail.Send alone, and nothing that reads mail', () => {
    const cfg = { ...config, tenantId: 'common' };
    const mail =
      new URL(new MicrosoftOAuth(cfg).authorizationUrl('S', ['MAIL_SEND'])).searchParams.get(
        'scope',
      ) ?? '';
    expect(mail).toContain('https://graph.microsoft.com/Mail.Send');
    expect(mail).not.toContain('Calendars');
    expect(mail).not.toMatch(/Mail\.(Read|ReadWrite)/);
    expect(mail).toContain('offline_access');
  });
});

describe('a message as the provider receives it', () => {
  it('is plain text, UTF-8, with the body encoded so no line can be read as a header', () => {
    const mime = buildMime(input);
    expect(mime).toContain('From: "Asha Rao" <asha@example.com>');
    expect(mime).toContain('To: rahul@xyz.ai');
    expect(mime).toContain('Subject: ML Engineering Intern at XYZ AI');
    expect(mime).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(mime).toContain('Content-Transfer-Encoding: base64');
    const body = mime.split('\r\n\r\n')[1] ?? '';
    expect(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8')).toContain(
      'I built DriftWatch.',
    );
  });

  it('cannot be made to carry an extra header through the subject or a name', () => {
    const mime = buildMime({
      ...input,
      subject: 'Hello\r\nBcc: everyone@example.com',
      fromName: 'Asha\r\nBcc: x@example.com',
    });
    const headers = mime.split('\r\n\r\n')[0] ?? '';
    expect(headers.split('\r\n').filter((l) => l.startsWith('Bcc:'))).toEqual([]);
  });

  it('keeps other languages intact', () => {
    const mime = buildMime({ ...input, subject: 'नमस्ते XYZ', bodyText: 'धन्यवाद' });
    expect(mime).toContain('Subject: =?UTF-8?B?');
    const body = mime.split('\r\n\r\n')[1] ?? '';
    expect(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8')).toBe('धन्यवाद');
  });

  it('knows a real address from nonsense', () => {
    expect(isValidAddress('rahul@xyz.ai')).toBe(true);
    for (const bad of [
      '',
      'rahul',
      'rahul@',
      '@xyz.ai',
      'a b@xyz.ai',
      'a@b',
      'x@y.z>,evil@z.com',
      'a@b.c\r\nBcc: d@e.f',
    ]) {
      expect(isValidAddress(bad), bad).toBe(false);
    }
  });
});

describe('Gmail', () => {
  it('sends the raw message with the access token, and returns the ids it was given', async () => {
    const { calls, http } = fakeFetch({ json: { id: 'm1', threadId: 't1' } });
    const result = await new GmailMail(http).send('TOKEN', input);
    expect(result).toMatchObject({ providerMessageId: 'm1', providerThreadId: 't1' });
    expect(calls[0]?.url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(calls[0]?.headers.authorization).toBe('Bearer TOKEN');
    const raw = (JSON.parse(calls[0]?.body ?? '{}') as { raw: string }).raw;
    expect(Buffer.from(raw, 'base64url').toString()).toContain(
      'Subject: ML Engineering Intern at XYZ AI',
    );
  });

  it('never calls an address nobody could receive at, and sends nothing', async () => {
    const { calls, http } = fakeFetch();
    await expect(
      new GmailMail(http).send('T', { ...input, to: ['nonsense'] }),
    ).rejects.toMatchObject({
      outcome: 'NOT_SENT',
    });
    expect(calls).toHaveLength(0);
  });

  it('treats a refusal as a clear no: nothing was sent', async () => {
    for (const status of [400, 401, 403, 404, 429]) {
      const { http } = fakeFetch({ status, json: {} });
      const error = await new GmailMail(http).send('T', input).catch((e: unknown) => e);
      expect(error, String(status)).toBeInstanceOf(MailSendError);
      expect((error as MailSendError).outcome).toBe('NOT_SENT');
    }
  });

  it('treats an outage or a lost connection as unclear: it may have gone', async () => {
    for (const response of [{ status: 500 }, { status: 503 }, 'throw' as const]) {
      const { http } = fakeFetch(response);
      const error = (await new GmailMail(http)
        .send('T', input)
        .catch((e: unknown) => e)) as MailSendError;
      expect(error.outcome, JSON.stringify(response)).toBe('UNKNOWN');
      expect(error.userMessage).toMatch(/Check your Sent folder/);
    }
  });

  it('does not call it sent when a success comes back without an id', async () => {
    const { http } = fakeFetch({ json: {} });
    const error = (await new GmailMail(http)
      .send('T', input)
      .catch((e: unknown) => e)) as MailSendError;
    expect(error.outcome).toBe('UNKNOWN');
  });

  it('tells the student to reconnect, in words about email', async () => {
    const { http } = fakeFetch({ status: 401 });
    const error = (await new GmailMail(http)
      .send('T', input)
      .catch((e: unknown) => e)) as MailSendError;
    expect(error.kind).toBe('AUTH');
    expect(error.userMessage).toContain('send email for you');
    expect(error.userMessage).not.toContain('calendar');
  });
});

describe('Outlook through Graph', () => {
  it('creates the message, then sends it, and records the ids', async () => {
    const { calls, http } = fakeFetch(
      { json: { id: 'g1', conversationId: 'c1' } },
      { status: 202 },
    );
    const result = await new GraphMail(http).send('TOKEN', input);
    expect(result).toMatchObject({ providerMessageId: 'g1', providerThreadId: 'c1' });
    expect(
      calls.map((c) => `${c.method} ${c.url.replace('https://graph.microsoft.com/v1.0/me', '')}`),
    ).toEqual(['POST /messages', 'POST /messages/g1/send']);
    const created = JSON.parse(calls[0]?.body ?? '{}') as {
      toRecipients: { emailAddress: { address: string } }[];
      body: { contentType: string };
    };
    expect(created.toRecipients[0]?.emailAddress.address).toBe('rahul@xyz.ai');
    expect(created.body.contentType).toBe('Text');
  });

  it('a failure to create the message is always a clear no, even from an outage', async () => {
    for (const response of [{ status: 503 }, 'throw' as const, { status: 401 }]) {
      const { calls, http } = fakeFetch(response);
      const error = (await new GraphMail(http)
        .send('T', input)
        .catch((e: unknown) => e)) as MailSendError;
      expect(error.outcome, JSON.stringify(response)).toBe('NOT_SENT');
      expect(calls).toHaveLength(1);
    }
  });

  it('a failure of the send itself is judged as Gmail’s is', async () => {
    const { http } = fakeFetch({ json: { id: 'g1' } }, { status: 503 });
    const error = (await new GraphMail(http)
      .send('T', input)
      .catch((e: unknown) => e)) as MailSendError;
    expect(error.outcome).toBe('UNKNOWN');
    const clear = fakeFetch({ json: { id: 'g1' } }, { status: 403 });
    expect(
      ((await new GraphMail(clear.http).send('T', input).catch((e: unknown) => e)) as MailSendError)
        .outcome,
    ).toBe('NOT_SENT');
  });
});

describe('the fake mailbox used in tests', () => {
  it('records sends, refuses on request, and can deliver and lose the answer', async () => {
    const mail = new FakeMail();
    expect((await mail.send('T', input)).providerMessageId).toBe('fake-msg-google-1');
    mail.failNext('CLIENT');
    await expect(mail.send('T', input)).rejects.toMatchObject({ outcome: 'NOT_SENT' });
    mail.loseNextAnswer();
    await expect(mail.send('T', input)).rejects.toMatchObject({ outcome: 'UNKNOWN' });
    // The lost-answer send did go: the mailbox has it.
    expect(mail.sent).toHaveLength(2);
    await expect(mail.send('T', { ...input, to: ['bad'] })).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('an email with files', () => {
  const pdf = Buffer.from('%PDF-1.4 resume bytes');
  const files = [
    { fileName: 'Asha Rao – Resume.pdf', mimeType: 'application/pdf', content: pdf },
    { fileName: 'cert.png', mimeType: 'image/png', content: Buffer.from([1, 2, 3, 4]) },
  ];
  const withFiles: ProviderMailInput = { ...input, attachments: files };

  it('is multipart: the text first, then each file as base64 with its name', () => {
    const mime = buildMime(withFiles);
    expect(mime).toMatch(/Content-Type: multipart\/mixed; boundary="coldprep-[0-9a-f]{24}"/);
    const boundary = /boundary="([^"]+)"/.exec(mime)?.[1] ?? '';
    const parts = mime.split(`--${boundary}`);
    // the headers, the text, two files, and the closing marker
    expect(parts).toHaveLength(5);
    expect(parts[1]).toContain('text/plain');
    expect(parts[2]).toContain('Content-Type: application/pdf');
    expect(parts[2]).toContain('Content-Disposition: attachment;');
    expect(parts[2]).toContain(pdf.toString('base64'));
    expect(parts[3]).toContain('name="cert.png"');
    expect(parts[4]?.trim()).toBe('--');
  });

  it('names a file in plain ASCII and in UTF-8, so every mail program reads it', () => {
    const mime = buildMime(withFiles);
    expect(mime).toContain('filename="Asha Rao _ Resume.pdf"');
    expect(mime).toContain("filename*=UTF-8''Asha%20Rao%20%E2%80%93%20Resume.pdf");
  });

  it('cannot be made to add a header or a part through a file name', () => {
    const mime = buildMime({
      ...input,
      attachments: [
        {
          fileName: 'a.pdf"\r\nContent-Type: text/html\r\n\r\n<script>',
          mimeType: 'application/pdf',
          content: pdf,
        },
      ],
    });
    expect(mime).not.toMatch(/\r\nContent-Type: text\/html/);
    expect(mime.match(/Content-Disposition/g)).toHaveLength(1);
  });

  it('with no files is the same plain message as before', () => {
    expect(buildMime({ ...input, attachments: [] })).toBe(buildMime(input));
  });

  it('goes to Gmail through the upload route, as the raw message', async () => {
    const f = fakeFetch({ json: { id: 'm1', threadId: 't1' } });
    const result = await new GmailMail(f.http).send('tok', withFiles);
    expect(result.providerMessageId).toBe('m1');
    expect(f.calls[0]?.url).toContain('/upload/gmail/v1/users/me/messages/send?uploadType=media');
    expect(f.calls[0]?.headers['content-type']).toBe('message/rfc822');
    expect(f.calls[0]?.body).toContain('multipart/mixed');
    expect(f.calls[0]?.body).toContain(pdf.toString('base64'));
  });

  it('with no files still goes to Gmail as it did', async () => {
    const f = fakeFetch({ json: { id: 'm1', threadId: 't1' } });
    await new GmailMail(f.http).send('tok', input);
    expect(f.calls[0]?.url).not.toContain('/upload/');
    expect(f.calls[0]?.headers['content-type']).toBe('application/json');
  });

  it('is carried to Outlook as file attachments on the message it creates', async () => {
    const f = fakeFetch({ json: { id: 'o1', conversationId: 'c1' } }, { status: 202 });
    await new GraphMail(f.http).send('tok', withFiles);
    const created = JSON.parse(f.calls[0]?.body ?? '{}') as {
      attachments: { name: string; contentType: string; contentBytes: string }[];
    };
    expect(created.attachments).toHaveLength(2);
    expect(created.attachments[0]).toMatchObject({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: 'Asha Rao – Resume.pdf',
      contentType: 'application/pdf',
      contentBytes: pdf.toString('base64'),
    });
  });

  it('a refusal of a message with files is a clear no, an outage is not', async () => {
    const refused = fakeFetch({ status: 403, json: {} });
    await expect(new GmailMail(refused.http).send('tok', withFiles)).rejects.toMatchObject({
      outcome: 'NOT_SENT',
    });
    const outage = fakeFetch({ status: 503, json: {} });
    await expect(new GmailMail(outage.http).send('tok', withFiles)).rejects.toMatchObject({
      outcome: 'UNKNOWN',
    });
  });
});

describe('a follow-up goes into the conversation it follows', () => {
  const followUp: ProviderMailInput = {
    ...input,
    subject: 'Re: ML Engineering Intern at XYZ AI',
    messageId: 'new-id-1@example.com',
    thread: {
      providerThreadId: 'thread-9',
      inReplyTo: '<orig-1@example.com>',
      replyToProviderMessageId: 'gmail-msg-1',
    },
  };

  it('carries its own Message-ID and refers to the one it follows', () => {
    const mime = buildMime(followUp);
    expect(mime).toContain('Message-ID: <new-id-1@example.com>');
    expect(mime).toContain('In-Reply-To: <orig-1@example.com>');
    expect(mime).toContain('References: <orig-1@example.com>');
  });

  it('puts nothing odd in a header through an id', () => {
    const mime = buildMime({
      ...followUp,
      messageId: 'x@example.com>\r\nBcc: evil@example.com',
      thread: {
        providerThreadId: 't',
        inReplyTo: 'a@b.c\r\nBcc: evil@example.com',
        replyToProviderMessageId: null,
      },
    });
    expect(mime).not.toMatch(/Bcc:/);
    expect(mime).not.toMatch(/Message-ID:/);
    expect(mime).not.toMatch(/In-Reply-To:/);
  });

  it('an ordinary email has neither', () => {
    const mime = buildMime(input);
    expect(mime).not.toMatch(/In-Reply-To|References/);
  });

  it('is sent to Gmail with the thread id beside the message', async () => {
    const f = fakeFetch({ json: { id: 'm2', threadId: 'thread-9' } });
    const result = await new GmailMail(f.http).send('tok', followUp);
    const body = JSON.parse(f.calls[0]?.body ?? '{}') as { raw: string; threadId: string };
    expect(body.threadId).toBe('thread-9');
    expect(Buffer.from(body.raw, 'base64url').toString()).toContain(
      'In-Reply-To: <orig-1@example.com>',
    );
    expect(result.providerThreadId).toBe('thread-9');
  });

  it('with files as well, goes up as one multipart upload that names the thread', async () => {
    const f = fakeFetch({ json: { id: 'm2', threadId: 'thread-9' } });
    await new GmailMail(f.http).send('tok', {
      ...followUp,
      attachments: [
        { fileName: 'cv.pdf', mimeType: 'application/pdf', content: Buffer.from('%PDF-1.4 x') },
      ],
    });
    expect(f.calls[0]?.url).toContain('uploadType=multipart');
    expect(f.calls[0]?.headers['content-type']).toMatch(/^multipart\/related; boundary=/);
    expect(f.calls[0]?.body).toContain('{"threadId":"thread-9"}');
    expect(f.calls[0]?.body).toContain('Content-Type: message/rfc822');
    expect(f.calls[0]?.body).toContain('filename="cv.pdf"');
  });

  it('is created as a reply in Outlook, addressed to who it was sent to, with its files, then sent', async () => {
    const f = fakeFetch(
      { json: { id: 'draft-2', conversationId: 'conv-1' } }, // createReply
      { json: {} }, // PATCH
      { json: {} }, // attachment
      { status: 202 }, // send
    );
    const result = await new GraphMail(f.http).send('tok', {
      ...followUp,
      attachments: [
        { fileName: 'cv.pdf', mimeType: 'application/pdf', content: Buffer.from('%PDF-1.4 x') },
      ],
    });
    expect(f.calls.map((c) => c.url.replace('https://graph.microsoft.com/v1.0/me', ''))).toEqual([
      '/messages/gmail-msg-1/createReply',
      '/messages/draft-2',
      '/messages/draft-2/attachments',
      '/messages/draft-2/send',
    ]);
    const patched = JSON.parse(f.calls[1]?.body ?? '{}') as {
      toRecipients: { emailAddress: { address: string } }[];
      subject: string;
    };
    expect(patched.toRecipients[0]?.emailAddress.address).toBe('rahul@xyz.ai');
    expect(patched.subject).toBe('Re: ML Engineering Intern at XYZ AI');
    expect(result).toMatchObject({ providerMessageId: 'draft-2', providerThreadId: 'conv-1' });
  });

  it('a failure before the Outlook reply is sent is a clear no, and one in the send is not', async () => {
    const early = fakeFetch({ status: 503, json: {} });
    await expect(new GraphMail(early.http).send('tok', followUp)).rejects.toMatchObject({
      outcome: 'NOT_SENT',
    });
    const late = fakeFetch(
      { json: { id: 'draft-2', conversationId: 'conv-1' } },
      { json: {} },
      { status: 503, json: {} },
    );
    await expect(new GraphMail(late.http).send('tok', followUp)).rejects.toMatchObject({
      outcome: 'UNKNOWN',
    });
  });

  it('stays in the conversation in the fake mailbox', async () => {
    const mail = new FakeMail('GOOGLE');
    const result = await mail.send('tok', followUp);
    expect(result.providerThreadId).toBe('thread-9');
  });
});
