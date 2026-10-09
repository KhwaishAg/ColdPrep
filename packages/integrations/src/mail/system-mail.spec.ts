import { describe, expect, it } from 'vitest';
import {
  NoSystemMailer,
  SmtpSystemMailer,
  SystemMailError,
  createSystemMailer,
} from './system-mail';

describe('system mail', () => {
  it('sends the message from the configured address, as plain text', async () => {
    const sent: unknown[] = [];
    const mailer = new SmtpSystemMailer('smtp://unused', 'ColdPrep <no-reply@example.test>', {
      sendMail: (m: unknown) => Promise.resolve(void sent.push(m)),
    } as never);
    await mailer.send({ to: 'asha@college.test', subject: 'Reset', text: 'Open the link.' });
    expect(sent).toEqual([
      {
        from: 'ColdPrep <no-reply@example.test>',
        to: 'asha@college.test',
        subject: 'Reset',
        text: 'Open the link.',
      },
    ]);
    expect(mailer.configured).toBe(true);
  });

  it('is not configured without both an address and a sender, and then sends nothing', async () => {
    expect(createSystemMailer({ url: '', from: '' }).configured).toBe(false);
    expect(createSystemMailer({ url: 'smtp://x', from: '' }).configured).toBe(false);
    expect(createSystemMailer({ url: 'smtp://x', from: 'a@b.test' }).configured).toBe(true);
    await expect(new NoSystemMailer().send()).resolves.toBeUndefined();
  });

  it('reports a refusal or an outage without the account, the server or the message', async () => {
    const failing = (code: string, responseCode?: number) =>
      new SmtpSystemMailer('smtp://secret-user:secret-pass@mail.test', 'a@b.test', {
        sendMail: () =>
          Promise.reject(
            Object.assign(new Error('535 secret-user:secret-pass rejected'), {
              code,
              responseCode,
            }),
          ),
      } as never);

    const refused = await failing('EAUTH', 535)
      .send({ to: 'x@y.test', subject: 's', text: 't' })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(SystemMailError);
    expect((refused as SystemMailError).reason).toBe('REFUSED');
    expect(String(refused)).not.toMatch(/secret|mail\.test/);

    const down = await failing('ECONNECTION')
      .send({ to: 'x@y.test', subject: 's', text: 't' })
      .catch((e: unknown) => e);
    expect((down as SystemMailError).reason).toBe('UNREACHABLE');
  });
});
