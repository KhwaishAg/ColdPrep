import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  MailSendRunner,
  OAuthStateSigner,
  S3AttachmentReader,
  SendConfirmationSigner,
  TokenCipher,
  TokenManager,
  createFakeRegistries,
  hashDraft,
  type MailOutcome,
} from '@coldprep/integrations';
import { DAILY_SEND_CAP } from '@coldprep/shared';
import {
  OBJECT_STORAGE_PORT,
  type ObjectStoragePort,
} from '../src/profile/adapters/object-storage.port';
import { AppModule } from '../src/app.module';
import { env } from '../src/config/config.module';
import { IntegrationKit } from '../src/integrations/integration-kit';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 4.1 exit condition (SRS 12.3): no email is sent without confirmation; a
 * successful send creates a communication record with provider ids; a transient
 * provider failure does not create a false sent state. Also FR-026 (confirmation
 * immediately before), FR-027, FR-029 (no duplicates, visible history), FR-030 (minimum
 * scopes), SRS 8.2 (cap, audit) and ownership (NFR-007).
 *
 * Providers are fakes and the job queue is a recorder, so nothing here sends anything;
 * the runner the worker uses is driven directly with the jobs the API queued.
 */
interface QueuedJob {
  queue: string;
  name: string;
  userId: string;
  idempotencyKey?: string;
  data: { outreachId?: string; idempotencyKey?: string };
}

describe('connecting email and sending (step 4.1)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `mail-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `mail-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';
  let companyId = '';
  let oppId = '';
  let contactId = '';
  const queued: QueuedJob[] = [];
  const fakes = createFakeRegistries();
  let runner: MailSendRunner;
  let signer: OAuthStateSigner;
  let confirmations: SendConfirmationSigner;
  let storage: ObjectStoragePort;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IntegrationKit)
      .useFactory({
        inject: [PrismaService],
        factory: (db: PrismaService) => {
          const cipher = TokenCipher.fromBase64(env().ENCRYPTION_KEY);
          signer = new OAuthStateSigner(env().ENCRYPTION_KEY);
          const tokens = new TokenManager(db, cipher, fakes.oauth);
          runner = new MailSendRunner(
            db,
            tokens,
            fakes.mail,
            () => new Date(),
            new S3AttachmentReader({
              endpoint: env().S3_ENDPOINT,
              region: env().S3_REGION,
              bucket: env().S3_BUCKET,
              accessKeyId: env().S3_ACCESS_KEY_ID,
              secretAccessKey: env().S3_SECRET_ACCESS_KEY,
              forcePathStyle: env().S3_FORCE_PATH_STYLE,
            }),
          );
          return { cipher, signer, oauth: fakes.oauth, calendars: fakes.calendars, tokens };
        },
      })
      .overrideProvider(JobsService)
      .useValue({
        enqueue: (args: QueuedJob) => {
          queued.push(args);
          return Promise.resolve({ jobId: randomUUID(), queue: args.queue, status: 'QUEUED' });
        },
        status: () => Promise.resolve({}),
        active: () => Promise.resolve([]),
        queueHealth: () => Promise.resolve({ reachable: true }),
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/auth') ? next() : parseJson(req, res, next),
    );
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get<ObjectStoragePort>(OBJECT_STORAGE_PORT, { strict: false });
    process.env.DISABLE_RATE_LIMIT = 'true';
    confirmations = new SendConfirmationSigner(env().ENCRYPTION_KEY);
    a = await signUp(alice);
    m = await signUp(mallory);
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id;

    await send('patch', '/me/profile', a, {
      degree: 'B.Tech',
      branch: 'CSE',
      graduationYear: 2027,
    }).expect(200);
    const project = (
      await send('post', '/me/projects', a, {
        name: 'Ticket router',
        description: 'Routes helpdesk tickets.',
        stack: ['Python'],
        metrics: ['Cut triage time from 3 hours to 25 minutes'],
      }).expect(201)
    ).body;
    await send('post', '/me/skills', a, {
      skillName: 'Python',
      proficiency: 'ADVANCED',
      projectIds: [project.id],
    }).expect(201);
    companyId = (
      await send('post', '/companies', a, {
        name: 'Mail Co',
        domain: `mailco-${run}.example`,
      }).expect(201)
    ).body.id;
    oppId = (
      await send('post', '/opportunities', a, {
        companyId,
        title: 'Backend Intern',
        type: 'INTERNSHIP',
      }).expect(201)
    ).body.id;
    contactId = (
      await send('post', `/companies/${companyId}/contacts`, a, {
        name: 'Rahul Sharma',
        role: 'Lead',
        email: 'rahul@mailco.example',
      }).expect(201)
    ).body.id;
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: [alice.email, mallory.email] } } });
    await app.close();
  });

  async function signUp(user: { email: string; password: string; name: string }) {
    const res = await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', 'http://localhost:3000')
      .send(user)
      .expect(200);
    const cookies = res.headers['set-cookie'];
    return (Array.isArray(cookies) ? cookies : [cookies]).map((c) => c.split(';')[0]).join('; ');
  }
  const get = (path: string, cookie: string) =>
    request(app.getHttpServer()).get(path).set('Cookie', cookie);
  const send = (
    method: 'post' | 'put' | 'patch' | 'delete',
    path: string,
    cookie: string,
    body?: object,
  ) => request(app.getHttpServer())[method](path).set('Cookie', cookie).send(body);

  /** The OAuth round trip, as the browser would make it. */
  async function connect(
    cookie: string,
    provider: 'google' | 'microsoft',
    capability?: 'MAIL_SEND' | 'CALENDAR',
  ) {
    const start = await send(
      'post',
      `/integrations/${provider}/connect`,
      cookie,
      capability ? { capability } : undefined,
    ).expect(201);
    const state = new URL(start.body.authUrl).searchParams.get('state') as string;
    return request(app.getHttpServer())
      .get(`/integrations/${provider}/callback`)
      .query({ code: `code-${provider}`, state })
      .set('Cookie', cookie)
      .redirects(0);
  }

  /**
   * A fresh draft to Rahul, written by the plain-draft rules so no model is needed. Sends
   * made a moment ago are moved back in time first, so the burst limit (tested on its own
   * below) does not trip over the tests that send one after another.
   */
  async function draft(): Promise<string> {
    const earlier = new Date(Date.now() - 5 * 60_000);
    await prisma.outreach.updateMany({
      where: { userId: aliceId, sentAt: { gte: new Date(Date.now() - 90_000) } },
      data: { sentAt: earlier },
    });
    await prisma.outreach.updateMany({
      where: {
        userId: aliceId,
        status: 'QUEUED',
        updatedAt: { gte: new Date(Date.now() - 90_000) },
      },
      data: { updatedAt: earlier },
    });
    const { DraftRunner } = await import('@coldprep/ingestion');
    const out = await new DraftRunner({ db: prisma, llm: null }).run(
      { opportunityId: oppId, contactId, useAi: false },
      { userId: aliceId },
    );
    return out.outreachId;
  }

  async function confirm(id: string) {
    const prepared = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
    return send('post', `/outreach/${id}/send`, a, { token: prepared.token });
  }

  /** The worker's side: runs the job the API queued. */
  async function work(isLastAttempt = true): Promise<MailOutcome> {
    const job = queued.pop() as QueuedJob;
    expect(job.queue).toBe('mail-send');
    return runner.send({
      userId: job.userId,
      outreachId: job.data.outreachId as string,
      idempotencyKey: job.data.idempotencyKey as string,
      isLastAttempt,
    });
  }

  const status = async (id: string) =>
    (await prisma.outreach.findUniqueOrThrow({ where: { id } })).status;

  // ===========================================================================

  describe('connecting email (FR-030)', () => {
    it('asks for the send permission only, and not the calendar one', async () => {
      await connect(a, 'google', 'MAIL_SEND');
      expect(fakes.oauth.GOOGLE.lastCapabilities).toEqual(['MAIL_SEND']);
    });

    it('records it as a separate capability, and returns to the email part of Settings', async () => {
      const res = await connect(a, 'google', 'MAIL_SEND');
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/settings?section=email&connected=google');
      const row = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE' },
      });
      expect(row.capabilities).toEqual(['MAIL_SEND']);
      expect(row.grantedScopes).toContain('https://www.googleapis.com/auth/gmail.send');
      const audit = await prisma.auditEvent.findFirst({
        where: { userId: aliceId, action: 'INTEGRATION_CONNECTED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(JSON.stringify(audit?.metadata)).toContain('MAIL_SEND');
      expect(JSON.stringify(audit?.metadata)).not.toMatch(/access-for|refresh-for/);
    });

    it('adds the calendar to the same account later, keeping both, and asks for both', async () => {
      const res = await connect(a, 'google', 'CALENDAR');
      expect(res.headers.location).toContain('section=calendar');
      expect(fakes.oauth.GOOGLE.lastCapabilities).toEqual(['MAIL_SEND', 'CALENDAR']);
      const row = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE' },
      });
      expect([...row.capabilities].sort()).toEqual(['CALENDAR', 'MAIL_SEND']);
    });

    it('does not record a permission the student unticked on the consent screen', async () => {
      await send('delete', '/integrations/google', a).expect(200);
      fakes.oauth.GOOGLE.grantMail = false;
      const res = await connect(a, 'google', 'MAIL_SEND');
      fakes.oauth.GOOGLE.grantMail = true;
      expect(res.headers.location).toContain('section=email&connect_error=partial');
      const rows = await prisma.connectedAccount.findMany({
        where: { userId: aliceId, provider: 'GOOGLE', status: 'CONNECTED' },
      });
      expect(rows.flatMap((r) => r.capabilities)).not.toContain('MAIL_SEND');
    });

    it('says plainly when the student declines', async () => {
      const start = await send('post', '/integrations/google/connect', a, {
        capability: 'MAIL_SEND',
      }).expect(201);
      const state = new URL(start.body.authUrl).searchParams.get('state') as string;
      const res = await request(app.getHttpServer())
        .get('/integrations/google/callback')
        .query({ error: 'access_denied', state })
        .set('Cookie', a)
        .redirects(0);
      expect(res.headers.location).toContain('section=email&connect_error=denied');
    });
  });

  describe('before sending is possible', () => {
    let id = '';
    beforeAll(async () => {
      id = await draft();
    });

    it('says what to do when no email is connected, and will not prepare a send', async () => {
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.send).toMatchObject({ available: false, account: null });
      expect(detail.send.reason).toMatch(/not connected yet/);
      await send('post', `/outreach/${id}/send/prepare`, a).expect(400);
      await send('post', `/outreach/${id}/send`, a, { token: 'x'.repeat(40) }).expect(409);
    });

    it('says what is missing when the contact has no address', async () => {
      await connect(a, 'google', 'MAIL_SEND');
      const bare = (
        await send('post', `/companies/${companyId}/contacts`, a, { name: 'No Address' }).expect(
          201,
        )
      ).body.id;
      await send('patch', `/outreach/${id}/recipient`, a, { contactId: bare }).expect(200);
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.send.reason).toMatch(/no email address/);
      await send('patch', `/outreach/${id}/recipient`, a, { contactId }).expect(200);
    });

    it('will not send an email with a claim that is not in the profile', async () => {
      const original = (await get(`/outreach/${id}`, a).expect(200)).body.draft;
      await send('patch', `/outreach/${id}/draft`, a, {
        subject: original.subject,
        body: `${original.body}\n\nP.S. I led a team of 40 engineers.`,
      }).expect(200);
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.send.available).toBe(false);
      expect(detail.send.reason).toMatch(/Fix before sending/);
      await send('post', `/outreach/${id}/send/prepare`, a).expect(400);
      await send('post', `/outreach/${id}/draft/restore/1`, a).expect(200);
    });
  });

  describe('confirming and sending (FR-026)', () => {
    let id = '';
    beforeAll(async () => {
      id = await draft();
    });

    it('prepares a send by saying exactly what is about to go', async () => {
      const prepared = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
      expect(prepared).toMatchObject({
        from: { email: 'student@example.test', provider: 'GOOGLE' },
        to: { name: 'Rahul Sharma', email: 'rahul@mailco.example' },
        version: 1,
        previous: [],
        expiresInSeconds: 600,
      });
      expect(prepared.token).toBeTruthy();
      // Preparing sends nothing and changes nothing.
      expect(await status(id)).toBe('DRAFT');
      expect(queued).toHaveLength(0);
    });

    it('sends nothing without a confirmation, or with one that is not valid for this student, this email or now', async () => {
      await send('post', `/outreach/${id}/send`, a, {}).expect(400);
      await send('post', `/outreach/${id}/send`, a, {
        token: 'not-a-real-confirmation-token',
      }).expect(409);

      const prepared = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
      // Another student cannot use it.
      await send('post', `/outreach/${id}/send`, m, { token: prepared.token }).expect(409);
      // It is for this draft only.
      const other = await draft();
      await send('post', `/outreach/${other}/send`, a, { token: prepared.token }).expect(409);
      // Expired.
      const stale = confirmations.sign(
        { uid: aliceId, outreachId: id, version: 1, hash: 'x' },
        -1000,
      );
      await send('post', `/outreach/${id}/send`, a, { token: stale }).expect(409);
      expect(await status(id)).toBe('DRAFT');
      expect(queued).toHaveLength(0);
    });

    it('the confirmation is for exactly the text that was shown', async () => {
      const real = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
      const current = (await get(`/outreach/${id}`, a).expect(200)).body.draft;
      await send('patch', `/outreach/${id}/draft`, a, {
        subject: `${current.subject} (edited)`,
        body: current.body,
      }).expect(200);
      const res = await send('post', `/outreach/${id}/send`, a, { token: real.token }).expect(409);
      expect(res.body.message).toMatch(/changed after you confirmed/);
      expect(queued).toHaveLength(0);
      await send('post', `/outreach/${id}/draft/restore/1`, a).expect(200);
    });

    it('queues the send once, and a second request finds it taken (FR-029)', async () => {
      queued.length = 0;
      const prepared = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
      const draftNow = (await get(`/outreach/${id}`, a).expect(200)).body.draft;
      expect(draftNow.version).toBeGreaterThan(0);
      const first = send('post', `/outreach/${id}/send`, a, { token: prepared.token });
      const second = send('post', `/outreach/${id}/send`, a, { token: prepared.token });
      const results = await Promise.all([first, second]);
      expect(results.map((r) => r.status).sort()).toEqual([202, 409]);
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({ queue: 'mail-send', userId: aliceId });
      expect(await status(id)).toBe('QUEUED');
      // Nothing is sent by the API itself.
      expect(fakes.mail.GOOGLE.sent).toHaveLength(0);
    });

    it('a draft that is being sent cannot be edited or discarded', async () => {
      await send('patch', `/outreach/${id}/draft`, a, { subject: 'x', body: 'y' }).expect(409);
      await send('delete', `/outreach/${id}`, a).expect(409);
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.send).toMatchObject({ available: false, reason: 'This email is being sent.' });
    });

    it('is sent by the worker, and recorded with the provider’s own ids (FR-027)', async () => {
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'SENT', providerMessageId: 'fake-msg-google-1' });

      const sent = fakes.mail.GOOGLE.sent[0];
      expect(sent?.input).toMatchObject({
        fromEmail: 'student@example.test',
        to: ['rahul@mailco.example'],
      });
      expect(sent?.input.bodyText).toContain('Hi Rahul,');

      const row = await prisma.outreach.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({
        status: 'SENT',
        providerThreadId: 'fake-thread-1',
        lastError: null,
      });
      expect(row.sentAt).toBeTruthy();
      const message = await prisma.emailMessage.findFirstOrThrow({ where: { outreachId: id } });
      expect(message).toMatchObject({
        direction: 'OUTBOUND',
        provider: 'GOOGLE',
        providerMessageId: 'fake-msg-google-1',
        providerThreadId: 'fake-thread-1',
        fromEmail: 'student@example.test',
        toEmails: ['rahul@mailco.example'],
      });
      expect(message.bodyText).toContain('Hi Rahul,');
    });

    it('is audited without the email or its address (SRS 8.2, NFR-013)', async () => {
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { userId: aliceId, action: 'EMAIL_SENT', entityId: id },
      });
      const text = JSON.stringify(audit.metadata);
      expect(text).toContain('mailco.example');
      expect(text).not.toContain('rahul@');
      expect(text).not.toContain('Hi Rahul');
    });

    it('shows the visible send history (FR-029)', async () => {
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.status).toBe('SENT');
      expect(detail.attempts).toMatchObject([{ outcome: 'SENT', mayHaveSent: false }]);
      expect(detail.messages).toHaveLength(1);
      expect(detail.messages[0]).toMatchObject({
        providerMessageId: 'fake-msg-google-1',
        toEmails: ['rahul@mailco.example'],
      });
      expect(detail.send).toMatchObject({ available: false, reason: 'This email has been sent.' });
    });

    it('moves the role’s application to contacted, with an event on its timeline', async () => {
      const appId = (
        await send('post', '/applications', a, {
          opportunityId: oppId,
          channel: 'OFF_CAMPUS',
        }).expect(201)
      ).body.id;
      const again = await draft();
      await confirm(again).then((r) => expect(r.status).toBe(202));
      expect((await work()).outcome).toBe('SENT');
      const application = await prisma.application.findUniqueOrThrow({ where: { id: appId } });
      expect(application.stage).toBe('CONTACTED');
      const events = await prisma.applicationEvent.findMany({
        where: { applicationId: appId },
        orderBy: { createdAt: 'asc' },
      });
      const sentEvent = events.find((e) => e.type === 'OUTREACH_SENT');
      expect(sentEvent).toMatchObject({
        fromStage: 'DISCOVERED',
        toStage: 'CONTACTED',
        summary: 'Cold email sent',
      });
      expect(JSON.stringify(sentEvent?.metadata)).not.toContain('Hi Rahul');
    });

    it('a repeated job does nothing: the email cannot go twice', async () => {
      const before = fakes.mail.GOOGLE.sent.length;
      const outcome = await runner.send({
        userId: aliceId,
        outreachId: id,
        idempotencyKey: (await prisma.outreach.findUniqueOrThrow({ where: { id } }))
          .sendIdempotencyKey as string,
        isLastAttempt: true,
      });
      expect(outcome).toMatchObject({ outcome: 'SKIPPED' });
      expect(fakes.mail.GOOGLE.sent).toHaveLength(before);
    });

    it('tells the student about an earlier email to the same address before the next', async () => {
      const next = await draft();
      const prepared = (await send('post', `/outreach/${next}/send/prepare`, a).expect(200)).body;
      expect(prepared.previous.length).toBeGreaterThanOrEqual(1);
      expect(prepared.previous[0]).toHaveProperty('subject');
    });
  });

  describe('when the provider does not take it (SRS 7)', () => {
    it('a clear refusal leaves the email unsent and ready to try again, and says so', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      const sentBefore = fakes.mail.GOOGLE.sent.length;
      fakes.mail.GOOGLE.failNext('CLIENT');
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(outcome.outcome === 'FAILED' && outcome.message).toMatch(/nothing was sent/);

      const row = await prisma.outreach.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('DELIVERY_FAILED');
      expect(row.sentAt).toBeNull();
      expect(row.providerThreadId).toBeNull();
      expect(await prisma.emailMessage.count({ where: { outreachId: id } })).toBe(0);
      expect(fakes.mail.GOOGLE.sent).toHaveLength(sentBefore);
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { entityId: id, action: 'EMAIL_SEND_FAILED' },
      });
      expect(audit.metadata).toMatchObject({ mayHaveSent: false });
      expect(
        await prisma.notification.count({
          where: { userId: aliceId, title: 'Your email was not sent' },
        }),
      ).toBeGreaterThan(0);

      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.lastError).toMatch(/nothing was sent/);
      expect(detail.attempts[0]).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      // And it can be sent again, once.
      expect(detail.send.available).toBe(true);
      await confirm(id).then((r) => expect(r.status).toBe(202));
      expect((await work()).outcome).toBe('SENT');
      expect(await status(id)).toBe('SENT');
    });

    it('a rate limit is retried, because nothing was sent; the last try gives up honestly', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      const job = queued[queued.length - 1] as QueuedJob;
      fakes.mail.GOOGLE.failNext('RATE_LIMIT', 2);
      const first = await runner.send({
        userId: aliceId,
        outreachId: id,
        idempotencyKey: job.data.idempotencyKey as string,
        isLastAttempt: false,
      });
      expect(first.outcome).toBe('RETRY');
      expect(await status(id)).toBe('QUEUED');
      const last = await runner.send({
        userId: aliceId,
        outreachId: id,
        idempotencyKey: job.data.idempotencyKey as string,
        isLastAttempt: true,
      });
      expect(last).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(await status(id)).toBe('DELIVERY_FAILED');
      queued.pop();
    });

    it('an outage after the request went out is NOT retried, and is not called sent', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      const job = queued[queued.length - 1] as QueuedJob;
      fakes.mail.GOOGLE.failNext('SERVER');
      const outcome = await runner.send({
        userId: aliceId,
        outreachId: id,
        idempotencyKey: job.data.idempotencyKey as string,
        isLastAttempt: false,
      });
      // Not RETRY: a retry could send a second copy.
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: true });
      expect(outcome.outcome === 'FAILED' && outcome.message).toMatch(/Check your Sent folder/);
      const row = await prisma.outreach.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('DELIVERY_FAILED');
      expect(row.sentAt).toBeNull();
      expect(await prisma.emailMessage.count({ where: { outreachId: id } })).toBe(0);
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { entityId: id, action: 'EMAIL_SEND_FAILED' },
      });
      expect(audit.metadata).toMatchObject({ mayHaveSent: true });
      expect(
        await prisma.notification.count({
          where: { userId: aliceId, title: 'Check whether your email went' },
        }),
      ).toBeGreaterThan(0);
      queued.pop();
    });

    it('delivered but the answer was lost: still not recorded as sent, and the student is told to look', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      fakes.mail.GOOGLE.loseNextAnswer();
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: true });
      expect(await status(id)).toBe('DELIVERY_FAILED');
      expect(await prisma.emailMessage.count({ where: { outreachId: id } })).toBe(0);
    });

    it('a permission the provider withdrew asks for a reconnect, and sends nothing', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      fakes.mail.GOOGLE.failNext('AUTH');
      const outcome = await work();
      expect(outcome.outcome === 'FAILED' && outcome.message).toMatch(
        /no longer lets ColdPrep send email/,
      );
      const account = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE', capabilities: { has: 'MAIL_SEND' } },
      });
      expect(account.status).toBe('EXPIRED');
      expect((await get(`/outreach/${id}`, a).expect(200)).body.send.reason).toMatch(
        /not connected/,
      );
      await connect(a, 'google', 'MAIL_SEND');
    });

    it('is checked once more at the last moment: a recipient lost since is not sent to', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      await prisma.contact.update({ where: { id: contactId }, data: { email: null } });
      const sentBefore = fakes.mail.GOOGLE.sent.length;
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(fakes.mail.GOOGLE.sent).toHaveLength(sentBefore);
      await prisma.contact.update({
        where: { id: contactId },
        data: { email: 'rahul@mailco.example' },
      });
    });

    it('is not sent if the connection was removed after it was accepted', async () => {
      const id = await draft();
      await confirm(id).then((r) => expect(r.status).toBe(202));
      await send('delete', '/integrations/google', a).expect(200);
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(outcome.outcome === 'FAILED' && outcome.message).toMatch(/not connected/);
      await connect(a, 'google', 'MAIL_SEND');
    });
  });

  describe('limits (SRS 8.1, 8.2)', () => {
    it('refuses past the daily cap, and says why', async () => {
      const id = await draft();
      const recent = await prisma.outreach.count({
        where: { userId: aliceId, sentAt: { gte: new Date(Date.now() - 86_400_000) } },
      });
      await prisma.outreach.createMany({
        data: Array.from({ length: DAILY_SEND_CAP - recent }, (_, i) => ({
          userId: aliceId,
          status: 'SENT' as const,
          subject: `earlier ${i}`,
          sentAt: new Date(Date.now() - 2 * 3_600_000),
          companyId,
        })),
      });
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.send.available).toBe(false);
      expect(detail.send.reason).toMatch(/most ColdPrep sends in a day/);
      await send('post', `/outreach/${id}/send/prepare`, a).expect(400);
      expect(queued).toHaveLength(0);
      await prisma.outreach.deleteMany({
        where: { userId: aliceId, subject: { startsWith: 'earlier ' } },
      });
    });

    it('refuses a burst, so one slip cannot become a flood', async () => {
      const id = await draft();
      await prisma.outreach.deleteMany({
        where: { userId: aliceId, subject: { startsWith: 'burst ' } },
      });
      await prisma.outreach.createMany({
        data: Array.from({ length: 3 }, (_, i) => ({
          userId: aliceId,
          status: 'SENT' as const,
          subject: `burst ${i}`,
          sentAt: new Date(Date.now() - 10_000),
          companyId,
        })),
      });
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.send.reason).toMatch(/Wait a minute/);
      await prisma.outreach.deleteMany({
        where: { userId: aliceId, subject: { startsWith: 'burst ' } },
      });
    });
  });

  describe('a send that never reports back', () => {
    it('is not left "sending" for ever, and is never called sent', async () => {
      const id = await draft();
      await prisma.outreach.update({
        where: { id },
        data: {
          status: 'QUEUED',
          sendIdempotencyKey: 'stuck',
          updatedAt: new Date(Date.now() - 11 * 60_000),
        },
      });
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.status).toBe('DELIVERY_FAILED');
      expect(detail.lastError).toMatch(/could not confirm whether this email was sent/);
      expect(detail.sentAt).toBeNull();
    });
  });

  describe('attachments', () => {
    const pdf = (extra = 200) =>
      Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(extra, 0x20)]);
    const upload = (cookie: string, id: string, body: Buffer, filename: string) =>
      request(app.getHttpServer())
        .post(`/outreach/${id}/attachments`)
        .set('Cookie', cookie)
        .attach('file', body, { filename, contentType: 'application/pdf' });
    const attachmentsOf = async (id: string) =>
      (await get(`/outreach/${id}`, a).expect(200)).body.attachments as {
        id: string;
        kind: string;
        fileName: string;
        sizeBytes: number;
      }[];
    let resumeKey = '';
    let resumeId = '';

    beforeAll(async () => {
      resumeKey = `resumes/${aliceId}/test-${run}.pdf`;
      await storage.put({ key: resumeKey, body: pdf(500), contentType: 'application/pdf' });
      resumeId = (
        await prisma.resume.create({
          data: {
            userId: aliceId,
            label: 'Resume',
            fileName: 'Alice Resume.pdf',
            mimeType: 'application/pdf',
            sizeBytes: pdf(500).length,
            storageKey: resumeKey,
            isPrimary: true,
          },
        })
      ).id;
    });

    it('takes a file, keeps it under the student, and lists it with the email', async () => {
      const id = await draft();
      const res = await upload(a, id, pdf(), 'Portfolio.pdf').expect(201);
      expect(res.body).toEqual([
        expect.objectContaining({
          kind: 'FILE',
          fileName: 'Portfolio.pdf',
          sizeBytes: pdf().length,
        }),
      ]);
      const row = await prisma.outreachAttachment.findFirstOrThrow({ where: { outreachId: id } });
      expect(row.storageKey.startsWith(`attachments/${aliceId}/`)).toBe(true);
      expect(row.ownsFile).toBe(true);
      expect((await storage.get(row.storageKey)).body.equals(pdf())).toBe(true);
      expect(await attachmentsOf(id)).toHaveLength(1);
    });

    it('decides what a file is by its bytes, not its name, and refuses what it cannot send', async () => {
      const id = await draft();
      const program = Buffer.from('MZ\x90\x00 a program pretending to be a document');
      const refused = await upload(a, id, program, 'resume.pdf').expect(400);
      expect(refused.body.message).toMatch(/PDF, Word \(\.docx\), PNG or JPEG/);
      await upload(a, id, Buffer.from('just some text, not a document'), 'notes.pdf').expect(400);
      // A zip that is not a Word document is not one.
      await upload(
        a,
        id,
        Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(50)]),
        'a.docx',
      ).expect(400);
      expect(await attachmentsOf(id)).toHaveLength(0);
      // A real image is fine, and is named for what it is.
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(30),
      ]);
      const ok = await upload(a, id, png, '../../certificate.pdf').expect(201);
      expect(ok.body[0].fileName).toBe('certificate.png');
    });

    it('allows three files and ten megabytes, and says which limit it hit', async () => {
      const id = await draft();
      await upload(a, id, pdf(), 'one.pdf').expect(201);
      await upload(a, id, pdf(), 'one.pdf').expect(400);
      await upload(a, id, pdf(), 'two.pdf').expect(201);
      await upload(a, id, pdf(), 'three.pdf').expect(201);
      const fourth = await upload(a, id, pdf(), 'four.pdf').expect(400);
      expect(fourth.body.message).toMatch(/up to 3 files/);

      const big = await draft();
      await upload(a, big, pdf(6 * 1024 * 1024), 'big-1.pdf').expect(201);
      const over = await upload(a, big, pdf(5 * 1024 * 1024), 'big-2.pdf').expect(400);
      expect(over.body.message).toMatch(/10\.0 MB in total/);
    });

    it('attaches the resume with one call, by reference', async () => {
      const id = await draft();
      const res = await send('post', `/outreach/${id}/attachments/resume`, a, {}).expect(201);
      expect(res.body).toEqual([
        expect.objectContaining({ kind: 'RESUME', fileName: 'Alice Resume.pdf' }),
      ]);
      const row = await prisma.outreachAttachment.findFirstOrThrow({ where: { outreachId: id } });
      expect(row).toMatchObject({ storageKey: resumeKey, ownsFile: false });
      // The detail offers the resume to attach, and the same one cannot go twice.
      const detail = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(detail.resumes).toEqual([expect.objectContaining({ id: resumeId, isPrimary: true })]);
      await send('post', `/outreach/${id}/attachments/resume`, a, {}).expect(400);
    });

    it('never attaches another student’s resume or touches their draft', async () => {
      const id = await draft();
      const theirs = await prisma.resume.create({
        data: {
          userId: (await prisma.user.findUniqueOrThrow({ where: { email: mallory.email } })).id,
          label: 'm',
          fileName: 'm.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 10,
          storageKey: 'resumes/mallory',
        },
      });
      await send('post', `/outreach/${id}/attachments/resume`, a, { resumeId: theirs.id }).expect(
        404,
      );
      await upload(m, id, pdf(), 'x.pdf').expect(404);
      await send('post', `/outreach/${id}/attachments/resume`, m, {}).expect(404);
      await upload(a, id, pdf(), 'mine.pdf').expect(201);
      const mine = (await attachmentsOf(id))[0];
      await send('delete', `/outreach/${id}/attachments/${mine?.id}`, m).expect(404);
      expect(await attachmentsOf(id)).toHaveLength(1);
    });

    it('removing a file deletes it, but removing the resume leaves the resume alone', async () => {
      const id = await draft();
      await upload(a, id, pdf(), 'own.pdf').expect(201);
      await send('post', `/outreach/${id}/attachments/resume`, a, {}).expect(201);
      const [own, resume] = await attachmentsOf(id);
      const ownKey = (await prisma.outreachAttachment.findUniqueOrThrow({ where: { id: own?.id } }))
        .storageKey;

      await send('delete', `/outreach/${id}/attachments/${own?.id}`, a).expect(200);
      await expect(storage.get(ownKey)).rejects.toBeTruthy();
      await send('delete', `/outreach/${id}/attachments/${resume?.id}`, a).expect(200);
      expect((await storage.get(resumeKey)).body.length).toBe(pdf(500).length);
      expect(await attachmentsOf(id)).toHaveLength(0);
    });

    it('discarding a draft takes its uploaded files with it', async () => {
      const id = await draft();
      await upload(a, id, pdf(), 'gone.pdf').expect(201);
      const key = (await prisma.outreachAttachment.findFirstOrThrow({ where: { outreachId: id } }))
        .storageKey;
      await send('delete', `/outreach/${id}`, a).expect(204);
      await expect(storage.get(key)).rejects.toBeTruthy();
    });

    it('is part of what the student confirms: adding or removing a file asks again', async () => {
      const id = await draft();
      await upload(a, id, pdf(), 'cv.pdf').expect(201);
      const prepared = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
      expect(prepared.attachments).toEqual([
        expect.objectContaining({ fileName: 'cv.pdf', sizeBytes: pdf().length }),
      ]);
      // A file added after the confirmation was given is not covered by it.
      await upload(a, id, pdf(), 'extra.pdf').expect(201);
      const refused = await send('post', `/outreach/${id}/send`, a, {
        token: prepared.token,
      }).expect(409);
      expect(refused.body.message).toMatch(/attachments/);
      // Confirmed afresh, it goes.
      await confirm(id).then((r) => expect(r.status).toBe(202));
      expect(queued.pop()?.name).toBe('mail-send');
    });

    it('is sent with the email, and recorded as having gone', async () => {
      const id = await draft();
      await upload(a, id, pdf(300), 'Portfolio.pdf').expect(201);
      await send('post', `/outreach/${id}/attachments/resume`, a, {}).expect(201);
      await confirm(id).then((r) => expect(r.status).toBe(202));

      const outcome = await work();
      expect(outcome.outcome).toBe('SENT');
      const sent = fakes.mail.GOOGLE.sent.at(-1)?.input.attachments;
      expect(sent?.map((f) => f.fileName).sort()).toEqual(['Alice Resume.pdf', 'Portfolio.pdf']);
      expect(sent?.find((f) => f.fileName === 'Portfolio.pdf')?.content.equals(pdf(300))).toBe(
        true,
      );
      expect(sent?.find((f) => f.fileName === 'Alice Resume.pdf')?.content.length).toBe(
        pdf(500).length,
      );

      // The audit trail says how many files, and not what they were.
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { userId: aliceId, action: 'EMAIL_SENT', entityId: id },
      });
      expect(audit.metadata).toMatchObject({ attachments: 2 });
      expect(JSON.stringify(audit.metadata)).not.toContain('Portfolio');

      // They stay on the email as the record of what went, and can no longer be changed.
      expect(await attachmentsOf(id)).toHaveLength(2);
      await upload(a, id, pdf(), 'late.pdf').expect(409);
      const first = (await attachmentsOf(id))[0];
      await send('delete', `/outreach/${id}/attachments/${first?.id}`, a).expect(409);
    });

    it('is not sent, and says why, when a file cannot be read at the last moment', async () => {
      const id = await draft();
      await upload(a, id, pdf(), 'vanishing.pdf').expect(201);
      await confirm(id).then((r) => expect(r.status).toBe(202));
      const key = (await prisma.outreachAttachment.findFirstOrThrow({ where: { outreachId: id } }))
        .storageKey;
      await storage.delete(key);

      const before = fakes.mail.GOOGLE.sent.length;
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(fakes.mail.GOOGLE.sent).toHaveLength(before);
      const row = await prisma.outreach.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('DELIVERY_FAILED');
      expect(row.lastError).toMatch(/could not read the attachment vanishing\.pdf/);
    });

    it('is not sent if the stored file is not the one that was added', async () => {
      const id = await draft();
      await upload(a, id, pdf(), 'swapped.pdf').expect(201);
      await confirm(id).then((r) => expect(r.status).toBe(202));
      const key = (await prisma.outreachAttachment.findFirstOrThrow({ where: { outreachId: id } }))
        .storageKey;
      await storage.put({ key, body: pdf(999), contentType: 'application/pdf' });

      const before = fakes.mail.GOOGLE.sent.length;
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(fakes.mail.GOOGLE.sent).toHaveLength(before);
    });
  });

  describe('ownership (NFR-007)', () => {
    it('another student cannot prepare or send a draft that is not theirs', async () => {
      const id = await draft();
      await send('post', `/outreach/${id}/send/prepare`, m).expect(404);
      await send('post', `/outreach/${id}/send`, m, { token: 'x'.repeat(40) }).expect(409);
    });
  });

  it('the confirmation check uses the recipient, subject and text together', () => {
    const base = hashDraft('a@b.co', 'Subject', 'Body');
    expect(hashDraft('a@b.co', 'Subject', 'Body')).toBe(base);
    expect(hashDraft('x@b.co', 'Subject', 'Body')).not.toBe(base);
    expect(hashDraft('a@b.co', 'Subject!', 'Body')).not.toBe(base);
    expect(hashDraft('a@b.co', 'Subject', 'Body.')).not.toBe(base);
    // Files are part of what is confirmed; with none the hash is what it always was.
    expect(hashDraft('a@b.co', 'Subject', 'Body', '')).toBe(base);
    expect(hashDraft('a@b.co', 'Subject', 'Body', 'a:10:a.pdf')).not.toBe(base);
  });
});
