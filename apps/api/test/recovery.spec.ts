import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { SystemMail, SystemMailer } from '@coldprep/integrations';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { SYSTEM_MAILER } from '../src/identity/system-mailer.token';
import { env } from '../src/config/config.module';

/**
 * FR-001 / SRS 12.1: a student who forgets their password can get back in. The mailbox is a
 * recording stand-in; what is asserted is what would have been sent, to whom, and that an
 * address with no account is answered the same way and gets nothing.
 */
describe('recovering access (SRS 12.1)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const email = `recover-${run}@example.test`;
  const outbox: SystemMail[] = [];
  const mailer: SystemMailer & { fail: boolean } = {
    configured: true,
    fail: false,
    send(mail) {
      if (this.fail) return Promise.reject(new Error('The mail server could not be reached.'));
      outbox.push(mail);
      return Promise.resolve();
    },
  };
  const ORIGIN = 'http://localhost:3000';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SYSTEM_MAILER)
      .useValue(mailer)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/auth') ? next() : parseJson(req, res, next),
    );
    await app.init();
    prisma = app.get(PrismaService);
    process.env.DISABLE_RATE_LIMIT = 'true';
    await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', ORIGIN)
      .send({ email, password: 'correct-horse-battery', name: 'Recover' })
      .expect(200);
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
  });

  const forgot = (to: string) =>
    request(app.getHttpServer())
      .post('/auth/request-password-reset')
      .set('Origin', ORIGIN)
      .send({ email: to, redirectTo: `${ORIGIN}/reset-password` });
  const settle = () => new Promise((r) => setTimeout(r, 300));

  it('emails a link to the address on the account, and nothing else about it', async () => {
    const before = outbox.length;
    await forgot(email).expect(200);
    await settle();
    expect(outbox).toHaveLength(before + 1);
    const mail = outbox.at(-1) as SystemMail;
    expect(mail.to).toBe(email);
    expect(mail.subject).toBe('Reset your ColdPrep password');
    expect(mail.text).toMatch(/https?:\/\/[^\s]+reset-password\/[A-Za-z0-9_-]+/);
    expect(mail.text).toMatch(/within the hour/);
    expect(mail.text).not.toMatch(/correct-horse/);
  });

  it('answers an address with no account exactly as it answers one with an account, and sends nothing', async () => {
    const before = outbox.length;
    const known = await forgot(email).expect(200);
    const unknown = await forgot(`nobody-${run}@example.test`).expect(200);
    await settle();
    expect(unknown.body).toEqual(known.body);
    expect(outbox).toHaveLength(before + 1);
    expect(outbox.at(-1)?.to).toBe(email);
  });

  it('still answers when the mail server is down, and does not say so to the page', async () => {
    mailer.fail = true;
    try {
      const res = await forgot(email).expect(200);
      expect(JSON.stringify(res.body)).not.toMatch(/mail server/i);
    } finally {
      mailer.fail = false;
    }
  });

  it('lets the student choose a new password with the link, and the old one stops working', async () => {
    await forgot(email).expect(200);
    await settle();
    const link = outbox.at(-1)?.text.match(/reset-password\/([A-Za-z0-9_-]+)/);
    expect(link).toBeTruthy();
    const token = (link as RegExpMatchArray)[1];
    await request(app.getHttpServer())
      .post('/auth/reset-password')
      .set('Origin', ORIGIN)
      .send({ token, newPassword: 'a-brand-new-passphrase-9' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/sign-in/email')
      .set('Origin', ORIGIN)
      .send({ email, password: 'correct-horse-battery' })
      .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
    await request(app.getHttpServer())
      .post('/auth/sign-in/email')
      .set('Origin', ORIGIN)
      .send({ email, password: 'a-brand-new-passphrase-9' })
      .expect(200);
  });

  it('puts the public path in the link when the API is only reachable behind one', async () => {
    const config = env() as { API_PUBLIC_PATH: string };
    config.API_PUBLIC_PATH = '/backend';
    try {
      await forgot(email).expect(200);
      await settle();
      expect(outbox.at(-1)?.text).toMatch(/\/backend\/auth\/reset-password\/[A-Za-z0-9_-]+/);
    } finally {
      config.API_PUBLIC_PATH = '';
    }
  });
});
