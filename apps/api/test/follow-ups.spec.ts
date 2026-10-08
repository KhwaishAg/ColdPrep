import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  MailSendRunner,
  MailSyncRunner,
  OAuthStateSigner,
  TokenCipher,
  TokenManager,
  createFakeRegistries,
  type InboundMail,
  type MailOutcome,
} from '@coldprep/integrations';
import { loadDraftSource, prepareDueFollowUps, scheduleFollowUp } from '@coldprep/db';
import { DraftRunner } from '@coldprep/ingestion';
import { FOLLOW_UP_CAP, blocking, buildDraftContext, checkDraft } from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { env } from '../src/config/config.module';
import { IntegrationKit } from '../src/integrations/integration-kit';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 4.3: follow-ups (FR-028, FR-040, FR-043, SRS 7, SRS 8.1) and the end-to-end flow of
 * SRS §14. A follow-up is a reminder with a draft, never an email that sends itself; it is
 * cancelled when a person replies, capped per contact, and never goes to someone the student
 * asked ColdPrep to stop contacting.
 *
 * Mailboxes are fakes and the job queue is a recorder; nothing here sends or reads real mail.
 */
interface QueuedJob {
  queue: string;
  name: string;
  userId: string;
  idempotencyKey?: string;
  data: { outreachId?: string; idempotencyKey?: string; accountId?: string };
}

const DAY = 86_400_000;

describe('follow-ups (step 4.3)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `fu-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `fu-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';
  let companyId = '';
  let oppId = '';
  let appId = '';
  let contactId = '';
  const domain = `followco-${run}.example`;
  const queued: QueuedJob[] = [];
  const fakes = createFakeRegistries();
  const reader = fakes.readers.GOOGLE;
  let sender: MailSendRunner;
  let sync: MailSyncRunner;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IntegrationKit)
      .useFactory({
        inject: [PrismaService],
        factory: (db: PrismaService) => {
          const cipher = TokenCipher.fromBase64(env().ENCRYPTION_KEY);
          const signer = new OAuthStateSigner(env().ENCRYPTION_KEY);
          const tokens = new TokenManager(db, cipher, fakes.oauth);
          sender = new MailSendRunner(db, tokens, fakes.mail);
          sync = new MailSyncRunner(db, tokens, fakes.readers);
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
    process.env.DISABLE_RATE_LIMIT = 'true';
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
    companyId = (await send('post', '/companies', a, { name: 'Follow Co', domain }).expect(201))
      .body.id;
    oppId = (
      await send('post', '/opportunities', a, {
        companyId,
        title: 'Backend Intern',
        type: 'INTERNSHIP',
      }).expect(201)
    ).body.id;
    appId = (
      await send('post', '/applications', a, {
        opportunityId: oppId,
        channel: 'OFF_CAMPUS',
      }).expect(201)
    ).body.id;
    contactId = (
      await send('post', `/companies/${companyId}/contacts`, a, {
        name: 'Rahul Sharma',
        role: 'Lead',
        email: `rahul@${domain}`,
      }).expect(201)
    ).body.id;
    await connect(a, 'MAIL_SEND');
    await connect(a, 'MAIL_READ');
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

  async function connect(cookie: string, capability: 'MAIL_SEND' | 'MAIL_READ') {
    const start = await send('post', '/integrations/google/connect', cookie, { capability }).expect(
      201,
    );
    const state = new URL(start.body.authUrl).searchParams.get('state') as string;
    return request(app.getHttpServer())
      .get('/integrations/google/callback')
      .query({ code: 'code-google', state })
      .set('Cookie', cookie)
      .redirects(0);
  }

  /** Moves recent sends back, so the burst limit (tested elsewhere) does not trip these. */
  async function relax() {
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
  }

  /** A fresh first email to Rahul, written by the plain-draft rules. */
  async function firstDraft(): Promise<string> {
    await relax();
    const out = await new DraftRunner({ db: prisma, llm: null }).run(
      { opportunityId: oppId, contactId, useAi: false },
      { userId: aliceId },
    );
    await prisma.outreach.update({ where: { id: out.outreachId }, data: { applicationId: appId } });
    return out.outreachId;
  }

  async function confirm(id: string) {
    const prepared = (await send('post', `/outreach/${id}/send/prepare`, a).expect(200)).body;
    return send('post', `/outreach/${id}/send`, a, { token: prepared.token });
  }

  async function work(): Promise<MailOutcome> {
    const job = queued.pop() as QueuedJob;
    expect(job.queue).toBe('mail-send');
    return sender.send({
      userId: job.userId,
      outreachId: job.data.outreachId as string,
      idempotencyKey: job.data.idempotencyKey as string,
      isLastAttempt: true,
    });
  }

  /** Writes an email, confirms it and has the worker send it. */
  async function sendFirst(): Promise<string> {
    const id = await firstDraft();
    await confirm(id).then((r) => expect(r.status).toBe(202));
    expect((await work()).outcome).toBe('SENT');
    return id;
  }

  /** The worker's sweep, limited to Alice so other students' follow-ups are never touched. */
  const sweep = (now: Date = new Date()) =>
    prepareDueFollowUps(prisma, now, 50, { userId: aliceId });

  const waiting = (outreachId: string) =>
    prisma.followUp.findFirst({ where: { outreachId, status: 'SCHEDULED' } });
  const forContact = () =>
    prisma.followUp.findMany({
      where: { userId: aliceId, contactId },
      orderBy: { createdAt: 'asc' },
    });

  /** A message arriving in Alice's inbox. */
  let counter = 0;
  function deliver(over: Partial<InboundMail> & { body: string }): InboundMail {
    counter += 1;
    const { body, ...rest } = over;
    const mail: InboundMail = {
      providerMessageId: `fu-${run}-${counter}`,
      providerThreadId: 'thread-1',
      subject: 'Re: Backend Intern at Follow Co',
      fromEmail: `rahul@${domain}`,
      fromName: 'Rahul Sharma',
      toEmails: ['student@example.test'],
      ccEmails: [],
      sentAt: new Date(Date.now() - 30_000 + counter * 1000),
      bodyText: body,
      ...rest,
    };
    reader.deliver(mail);
    return mail;
  }
  const look = () => sync.sync({ userId: aliceId, isLastAttempt: true });

  /** Clears the way between tests: nothing waiting, nothing stopped. */
  async function reset() {
    await prisma.followUp.deleteMany({ where: { userId: aliceId } });
    await prisma.stopContact.deleteMany({ where: { userId: aliceId } });
    await prisma.studentProfile.update({
      where: { userId: aliceId },
      data: { followUpsEnabled: true, followUpDelayDays: 5 },
    });
    await prisma.application.update({
      where: { id: appId },
      data: { stage: 'CONTACTED', isArchived: false },
    });
    reader.clear();
    // Earlier emails no longer count as answered, or as sent to him.
    await prisma.emailMessage.deleteMany({ where: { userId: aliceId, direction: 'INBOUND' } });
  }

  // ---- scheduling (FR-028) ---------------------------------------------------------------

  describe('scheduling', () => {
    it('a sent email schedules one follow-up, five days on by default, and sends nothing', async () => {
      await reset();
      const before = fakes.mail.GOOGLE.sent.length;
      const id = await sendFirst();
      const sentAt = (await prisma.outreach.findUniqueOrThrow({ where: { id } })).sentAt as Date;
      const f = await waiting(id);
      expect(f).toMatchObject({
        contactId,
        sequenceNumber: 1,
        status: 'SCHEDULED',
        followUpOutreachId: null,
      });
      expect(Math.round((f!.scheduledAt.getTime() - sentAt.getTime()) / DAY)).toBe(5);
      // Only the first email went. The follow-up is a record, not a send.
      expect(fakes.mail.GOOGLE.sent.length).toBe(before + 1);
    });

    it('lists it, not yet overdue', async () => {
      const res = (await get('/follow-ups', a).expect(200)).body;
      expect(res.waiting).toHaveLength(1);
      expect(res.overdue).toBe(0);
      expect(res.waiting[0]).toMatchObject({
        sequenceNumber: 1,
        overdue: false,
        company: { name: 'Follow Co' },
        contact: { name: 'Rahul Sharma' },
        role: 'Backend Intern',
        draftOutreachId: null,
      });
      expect(res.cap).toBe(FOLLOW_UP_CAP);
    });

    it('uses the delay the student chose, and refuses nonsense for it', async () => {
      await reset();
      expect((await get('/follow-ups/settings', a).expect(200)).body).toMatchObject({
        enabled: true,
        delayDays: 5,
      });
      await send('put', '/follow-ups/settings', a, { enabled: true, delayDays: 2 }).expect(200);
      const id = await sendFirst();
      const f = await waiting(id);
      const sentAt = (await prisma.outreach.findUniqueOrThrow({ where: { id } })).sentAt as Date;
      expect(Math.round((f!.scheduledAt.getTime() - sentAt.getTime()) / DAY)).toBe(2);
      for (const delayDays of [0, 31, 2.5, -1]) {
        await send('put', '/follow-ups/settings', a, { enabled: true, delayDays }).expect(400);
      }
      await send('put', '/follow-ups/settings', a, { enabled: 'yes', delayDays: 3 }).expect(400);
    });

    it('switching follow-ups off cancels what was waiting and schedules none after', async () => {
      await reset();
      const id = await sendFirst();
      expect(await waiting(id)).toBeTruthy();
      const res = await send('put', '/follow-ups/settings', a, {
        enabled: false,
        delayDays: 5,
      }).expect(200);
      expect(res.body.cancelled).toBeGreaterThanOrEqual(1);
      expect(await waiting(id)).toBeNull();
      const cancelled = await prisma.followUp.findFirstOrThrow({ where: { outreachId: id } });
      expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'OFF' });
      const second = await sendFirst();
      expect(await waiting(second)).toBeNull();
      await send('put', '/follow-ups/settings', a, { enabled: true, delayDays: 5 }).expect(200);
    });

    it('only one is waiting for an email at a time', async () => {
      await reset();
      const id = await sendFirst();
      const again = await scheduleFollowUp(prisma, {
        userId: aliceId,
        rootOutreachId: id,
        contactId,
        recipientEmail: `rahul@${domain}`,
        sentAt: new Date(),
        afterSequence: 0,
      });
      expect(again).toEqual({ scheduled: false, reason: 'DUPLICATE' });
      expect(await prisma.followUp.count({ where: { outreachId: id } })).toBe(1);
    });
  });

  // ---- when one falls due ------------------------------------------------------------------

  describe('when a follow-up falls due', () => {
    let original = '';
    let followUpId = '';

    it('is shown as overdue on the dashboard and in the list, but nothing is written before then', async () => {
      await reset();
      original = await sendFirst();
      const early = await sweep();
      expect(early).toEqual({ prepared: 0, cancelled: 0 });

      const f = (await waiting(original))!;
      followUpId = f.id;
      await prisma.followUp.update({
        where: { id: f.id },
        data: { scheduledAt: new Date(Date.now() - DAY) },
      });
      const list = (await get('/follow-ups', a).expect(200)).body;
      expect(list.overdue).toBe(1);
      expect(list.waiting[0].overdue).toBe(true);
      const dashboard = (await get('/analytics/dashboard', a).expect(200)).body;
      const item = dashboard.attention.find((x: { kind: string }) => x.kind === 'followups');
      expect(item).toMatchObject({ title: '1 follow-up is overdue', href: '/inbox?tab=followups' });
    });

    it('writes a short draft for the student to review, and tells them once', async () => {
      const notes = () =>
        prisma.notification.count({
          where: { userId: aliceId, title: 'A follow-up is ready to review' },
        });
      const before = await notes();
      expect(await sweep()).toEqual({ prepared: 1, cancelled: 0 });

      const f = await prisma.followUp.findUniqueOrThrow({ where: { id: followUpId } });
      expect(f.followUpOutreachId).toBeTruthy();
      const draft = await prisma.outreach.findUniqueOrThrow({
        where: { id: f.followUpOutreachId as string },
        include: { drafts: true },
      });
      expect(draft).toMatchObject({
        status: 'DRAFT',
        followUpOfId: original,
        contactId,
        companyId,
        applicationId: appId,
      });
      expect(draft.drafts).toHaveLength(1);
      expect(draft.drafts[0]).toMatchObject({ isAiGenerated: false, version: 1 });
      expect(draft.drafts[0]?.subject).toMatch(/^Re: Backend Intern at Follow Co/);
      expect(draft.drafts[0]?.body).toMatch(/^Hi Rahul,/);
      expect(draft.drafts[0]?.body).toContain('follow up on my earlier email');
      expect(await notes()).toBe(before + 1);

      // It passes the same checks as any email, with no figure or name that is not the student's.
      const loaded = await loadDraftSource(prisma, aliceId, {
        opportunityId: oppId,
        companyId,
        contactId,
      });
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        const issues = blocking(checkDraft(draft.drafts[0]!, buildDraftContext(loaded.source)));
        expect(issues).toEqual([]);
      }
    });

    it('does not write a second one if it runs again', async () => {
      expect(await sweep()).toEqual({ prepared: 0, cancelled: 0 });
      expect(await prisma.outreach.count({ where: { followUpOfId: original } })).toBe(1);
      await Promise.all([sweep(), sweep()]);
      expect(await prisma.outreach.count({ where: { followUpOfId: original } })).toBe(1);
    });

    it('opens in the composer as a follow-up that can be sent, and is not rewritten as a first email', async () => {
      const f = await prisma.followUp.findUniqueOrThrow({ where: { id: followUpId } });
      const detail = (await get(`/outreach/${f.followUpOutreachId}`, a).expect(200)).body;
      expect(detail.followUpOf).toMatchObject({ id: original });
      expect(detail.asFollowUp).toMatchObject({
        id: followUpId,
        status: 'SCHEDULED',
        sequenceNumber: 1,
      });
      expect(detail.send.available).toBe(true);
      const refused = await send('post', '/outreach/draft', a, {
        outreachId: f.followUpOutreachId,
      }).expect(400);
      expect(refused.body.message).toMatch(/edited by hand/);
      // The first email lists what follows it.
      const first = (await get(`/outreach/${original}`, a).expect(200)).body;
      expect(first.followUps).toEqual([
        expect.objectContaining({ id: followUpId, followUpOutreachId: f.followUpOutreachId }),
      ]);
    });

    it('is sent only when the student confirms it, into the same conversation', async () => {
      const f = await prisma.followUp.findUniqueOrThrow({ where: { id: followUpId } });
      const draftId = f.followUpOutreachId as string;
      const firstMessage = await prisma.emailMessage.findFirstOrThrow({
        where: { outreachId: original, direction: 'OUTBOUND' },
      });
      expect(firstMessage.rfcMessageId).toMatch(/^[0-9a-f-]+@/);

      const before = fakes.mail.GOOGLE.sent.length;
      await relax();
      await confirm(draftId).then((r) => expect(r.status).toBe(202));
      expect(fakes.mail.GOOGLE.sent.length).toBe(before); // confirming queues; the worker sends
      expect((await work()).outcome).toBe('SENT');

      const input = fakes.mail.GOOGLE.sent.at(-1)!.input;
      expect(input.thread).toEqual({
        providerThreadId: firstMessage.providerThreadId,
        inReplyTo: firstMessage.rfcMessageId,
        replyToProviderMessageId: firstMessage.providerMessageId,
      });
      expect(input.subject).toMatch(/^Re: /);
      expect(input.messageId).toMatch(/@/);

      const done = await prisma.followUp.findUniqueOrThrow({ where: { id: followUpId } });
      expect(done).toMatchObject({ status: 'SENT' });
      expect(done.sentAt).toBeTruthy();
      const message = await prisma.emailMessage.findFirstOrThrow({
        where: { outreachId: draftId, direction: 'OUTBOUND' },
      });
      expect(message.providerThreadId).toBe(firstMessage.providerThreadId);
      expect(message.rfcMessageId).toBe(input.messageId);
      const event = await prisma.applicationEvent.findFirst({
        where: { applicationId: appId, summary: 'Follow-up email sent' },
      });
      expect(event).toBeTruthy();
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { userId: aliceId, action: 'EMAIL_SENT', entityId: draftId },
      });
      expect(audit.metadata).toMatchObject({ followUp: true });
    });

    it('schedules the next one after it goes, and stops at the cap', async () => {
      const all = await forContact();
      const second = all.find((f) => f.sequenceNumber === 2 && f.status === 'SCHEDULED');
      expect(second).toBeTruthy();
      expect(second?.outreachId).toBe(original);

      // The second goes too: the cap is reached, and a third is never scheduled.
      await prisma.followUp.update({
        where: { id: second!.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      await sweep();
      const draftId = (await prisma.followUp.findUniqueOrThrow({ where: { id: second!.id } }))
        .followUpOutreachId as string;
      const draft = await prisma.outreach.findUniqueOrThrow({
        where: { id: draftId },
        include: { drafts: true },
      });
      expect(draft.drafts[0]?.body).toContain('following up once more');
      await relax();
      await confirm(draftId).then((r) => expect(r.status).toBe(202));
      expect((await work()).outcome).toBe('SENT');

      const sent = (await forContact()).filter((f) => f.status === 'SENT');
      expect(sent).toHaveLength(FOLLOW_UP_CAP);
      expect((await forContact()).filter((f) => f.status === 'SCHEDULED')).toHaveLength(0);
    });

    it('is not scheduled for any other email to the same person once the cap is reached', async () => {
      const id = await sendFirst();
      expect(await waiting(id)).toBeNull();
      const result = await scheduleFollowUp(prisma, {
        userId: aliceId,
        rootOutreachId: id,
        contactId,
        recipientEmail: `rahul@${domain}`,
        sentAt: new Date(),
        afterSequence: 0,
      });
      expect(result).toEqual({ scheduled: false, reason: 'CAP' });
    });
  });

  // ---- a reply cancels it (FR-028, SRS 8.1) ----------------------------------------------

  describe('when someone replies', () => {
    it('a reply from a person cancels the follow-up that was waiting', async () => {
      await reset();
      await prisma.followUp.deleteMany({ where: { userId: aliceId } });
      const id = await sendFirst();
      const thread = (await prisma.outreach.findUniqueOrThrow({ where: { id } }))
        .providerThreadId as string;
      expect(await waiting(id)).toBeTruthy();

      deliver({ providerThreadId: thread, body: 'Thanks for the note, we will be in touch.' });
      expect((await look()).outcome).toBe('DONE');
      expect(await waiting(id)).toBeNull();
      expect(await prisma.followUp.findFirstOrThrow({ where: { outreachId: id } })).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'REPLIED',
      });
      // And it never comes due.
      expect(await sweep(new Date(Date.now() + 30 * DAY))).toEqual({
        prepared: 0,
        cancelled: 0,
      });
    });

    it('an automatic reply is not an answer, and leaves the follow-up alone', async () => {
      await reset();
      const id = await sendFirst();
      const thread = (await prisma.outreach.findUniqueOrThrow({ where: { id } }))
        .providerThreadId as string;
      deliver({
        providerThreadId: thread,
        subject: 'Automatic reply: Backend Intern',
        body: 'I am out of the office until Monday.',
      });
      await look();
      expect(await waiting(id)).toBeTruthy();
    });

    it('a reply that arrives after the draft was written cancels it, and the draft can no longer be sent', async () => {
      await reset();
      const id = await sendFirst();
      const thread = (await prisma.outreach.findUniqueOrThrow({ where: { id } }))
        .providerThreadId as string;
      const f = (await waiting(id))!;
      await prisma.followUp.update({
        where: { id: f.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      await sweep();
      const draftId = (await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } }))
        .followUpOutreachId as string;
      // Confirmed, queued, and then the reply arrives before the worker gets to it.
      await relax();
      await confirm(draftId).then((r) => expect(r.status).toBe(202));

      deliver({ providerThreadId: thread, body: 'Thanks, I have passed it on to the team.' });
      await look();
      const before = fakes.mail.GOOGLE.sent.length;
      const outcome = await work();
      expect(outcome).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(fakes.mail.GOOGLE.sent.length).toBe(before);
      const row = await prisma.outreach.findUniqueOrThrow({ where: { id: draftId } });
      expect(row.lastError).toMatch(/cancelled|replied/i);

      const detail = (await get(`/outreach/${draftId}`, a).expect(200)).body;
      expect(detail.send).toMatchObject({ available: false });
      expect(detail.send.reason).toMatch(/This follow-up was cancelled. They replied./);
      await send('post', `/outreach/${draftId}/send/prepare`, a).expect(400);
    });

    it('a follow-up that falls due after a reply is stopped without writing anything', async () => {
      await reset();
      const id = await sendFirst();
      const f = (await waiting(id))!;
      // The reply is stored by hand, as if the sync had read it but cancelled nothing.
      await prisma.emailMessage.create({
        data: {
          userId: aliceId,
          provider: 'GOOGLE',
          providerMessageId: `late-${run}`,
          providerThreadId: (await prisma.outreach.findUniqueOrThrow({ where: { id } }))
            .providerThreadId as string,
          direction: 'INBOUND',
          fromEmail: `rahul@${domain}`,
          toEmails: ['student@example.test'],
          ccEmails: [],
          sentAt: new Date(),
          outreachId: id,
        },
      });
      await prisma.followUp.update({
        where: { id: f.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      expect(await sweep()).toEqual({ prepared: 0, cancelled: 1 });
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'REPLIED',
      });
      expect(await prisma.outreach.count({ where: { followUpOfId: id } })).toBe(0);
    });

    it('a finished application stops its follow-ups too', async () => {
      await reset();
      const id = await sendFirst();
      const f = (await waiting(id))!;
      await prisma.application.update({ where: { id: appId }, data: { stage: 'REJECTED' } });
      await prisma.followUp.update({
        where: { id: f.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      expect(await sweep()).toEqual({ prepared: 0, cancelled: 1 });
      expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).cancelReason).toBe(
        'FINISHED',
      );
    });

    it('shows today’s replies on the dashboard as companies that answered', async () => {
      await reset();
      const id = await sendFirst();
      const thread = (await prisma.outreach.findUniqueOrThrow({ where: { id } }))
        .providerThreadId as string;
      deliver({ providerThreadId: thread, body: 'Thank you, I will pass it along.' });
      await look();
      const dashboard = (await get('/analytics/dashboard', a).expect(200)).body;
      expect(dashboard.attention.find((x: { id: string }) => x.id === 'replies')).toMatchObject({
        title: '1 company replied today',
        tone: 'success',
        href: '/inbox',
      });
    });
  });

  // ---- stop contacting (SRS 7) -----------------------------------------------------------

  describe('stop contacting', () => {
    it('stops a person: follow-ups are cancelled, and nothing is sent to them, by hand or otherwise', async () => {
      await reset();
      const id = await sendFirst();
      expect(await waiting(id)).toBeTruthy();
      const res = await send('post', '/stop-contacts', a, {
        contactId,
        reason: 'Asked me to stop',
      }).expect(201);
      expect(res.body.cancelledFollowUps).toBe(1);
      expect(await prisma.followUp.findFirstOrThrow({ where: { outreachId: id } })).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'STOPPED',
      });
      const list = (await get('/stop-contacts', a).expect(200)).body;
      expect(list).toEqual([
        expect.objectContaining({ email: `rahul@${domain}`, reason: 'Asked me to stop' }),
      ]);

      // A new email to him cannot be sent, and the screen says why.
      const next = await firstDraft();
      const detail = (await get(`/outreach/${next}`, a).expect(200)).body;
      expect(detail.stopped).toBe(true);
      expect(detail.send).toMatchObject({ available: false });
      expect(detail.send.reason).toMatch(/stop contacting this person/);
      await send('post', `/outreach/${next}/send/prepare`, a).expect(400);
      await prisma.outreach.delete({ where: { id: next } });
    });

    it('also stops one that was already confirmed and queued, at the last moment', async () => {
      await reset();
      const draft = await firstDraft();
      await confirm(draft).then((r) => expect(r.status).toBe(202));
      await send('post', '/stop-contacts', a, { contactId }).expect(201);
      const before = fakes.mail.GOOGLE.sent.length;
      expect(await work()).toMatchObject({ outcome: 'FAILED', mayHaveSent: false });
      expect(fakes.mail.GOOGLE.sent.length).toBe(before);
      expect((await prisma.outreach.findUniqueOrThrow({ where: { id: draft } })).lastError).toMatch(
        /stop contacting this person/,
      );
    });

    it('schedules no follow-up to a stopped person, and can be undone', async () => {
      const result = await scheduleFollowUp(prisma, {
        userId: aliceId,
        rootOutreachId: (await prisma.outreach.findFirstOrThrow({ where: { userId: aliceId } })).id,
        contactId,
        recipientEmail: `rahul@${domain}`,
        sentAt: new Date(),
        afterSequence: 0,
      });
      expect(result).toEqual({ scheduled: false, reason: 'STOPPED' });

      const [stop] = (await get('/stop-contacts', a).expect(200)).body;
      await send('delete', `/stop-contacts/${stop.id}`, a).expect(200);
      expect((await get('/stop-contacts', a).expect(200)).body).toEqual([]);
      const draft = await firstDraft();
      expect((await get(`/outreach/${draft}`, a).expect(200)).body.stopped).toBe(false);
      await prisma.outreach.delete({ where: { id: draft } });
    });

    it('is audited by domain only, and both ways', async () => {
      const set = await prisma.auditEvent.findFirstOrThrow({
        where: { userId: aliceId, action: 'STOP_CONTACT_SET' },
        orderBy: { createdAt: 'desc' },
      });
      expect(JSON.stringify(set.metadata)).toContain(domain);
      expect(JSON.stringify(set.metadata)).not.toContain('rahul@');
      expect(
        await prisma.auditEvent.count({
          where: { userId: aliceId, action: 'STOP_CONTACT_CLEARED' },
        }),
      ).toBeGreaterThan(0);
    });

    it('needs an address to stop', async () => {
      const bare = (
        await send('post', `/companies/${companyId}/contacts`, a, { name: 'No Address' }).expect(
          201,
        )
      ).body.id;
      const refused = await send('post', '/stop-contacts', a, { contactId: bare }).expect(400);
      expect(refused.body.message).toMatch(/needs an email address/);
      await send('post', '/stop-contacts', a, {}).expect(400);
      const byAddress = await send('post', '/stop-contacts', a, {
        email: 'someone@example.org',
      }).expect(201);
      expect(byAddress.body.id).toBeTruthy();
      await send('delete', `/stop-contacts/${byAddress.body.id}`, a).expect(200);
    });
  });

  // ---- the student's control -----------------------------------------------------------------

  describe('moving, cancelling and writing one early', () => {
    it('can be moved to another day, but not into the past', async () => {
      await reset();
      const id = await sendFirst();
      const f = (await waiting(id))!;
      const later = new Date(Date.now() + 10 * DAY);
      await send('patch', `/follow-ups/${f.id}`, a, { scheduledAt: later.toISOString() }).expect(
        200,
      );
      expect(
        (await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).scheduledAt.getTime(),
      ).toBe(later.getTime());
      await send('patch', `/follow-ups/${f.id}`, a, {
        scheduledAt: new Date(Date.now() - 2 * DAY).toISOString(),
      }).expect(400);
      await send('patch', `/follow-ups/${f.id}`, a, { scheduledAt: 'tomorrow' }).expect(400);
    });

    it('can be written now, before it is due, and is the same draft if asked again', async () => {
      const id = (
        await prisma.followUp.findFirstOrThrow({ where: { userId: aliceId, status: 'SCHEDULED' } })
      ).id;
      const res = await send('post', `/follow-ups/${id}/prepare`, a).expect(200);
      expect(res.body.outreachId).toBeTruthy();
      const again = await send('post', `/follow-ups/${id}/prepare`, a).expect(200);
      expect(again.body.outreachId).toBe(res.body.outreachId);
      const parent = (await prisma.followUp.findUniqueOrThrow({ where: { id } })).outreachId;
      expect(await prisma.outreach.count({ where: { followUpOfId: parent } })).toBe(1);
    });

    it('discarding the draft cancels the follow-up, so it is not written again', async () => {
      const f = await prisma.followUp.findFirstOrThrow({
        where: { userId: aliceId, status: 'SCHEDULED', followUpOutreachId: { not: null } },
      });
      await send('delete', `/outreach/${f.followUpOutreachId}`, a).expect(204);
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'DISCARDED',
      });
      await prisma.followUp.update({
        where: { id: f.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      expect(await sweep()).toEqual({ prepared: 0, cancelled: 0 });
    });

    it('can be cancelled, and then cannot be moved or written', async () => {
      await reset();
      const id = await sendFirst();
      const f = (await waiting(id))!;
      await send('post', `/follow-ups/${f.id}/cancel`, a).expect(200);
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'STUDENT',
      });
      await send('patch', `/follow-ups/${f.id}`, a, {
        scheduledAt: new Date(Date.now() + DAY).toISOString(),
      }).expect(409);
      await send('post', `/follow-ups/${f.id}/cancel`, a).expect(409);
      const refused = await send('post', `/follow-ups/${f.id}/prepare`, a).expect(409);
      expect(refused.body.message).toMatch(/no longer waiting/);
      const recent = (await get('/follow-ups', a).expect(200)).body.recent;
      expect(recent[0]).toMatchObject({
        id: f.id,
        status: 'CANCELLED',
        reason: 'You cancelled it.',
      });
    });
  });

  describe('ownership (NFR-007)', () => {
    it('another student cannot see, move, cancel, write or stop anything of Alice’s', async () => {
      await reset();
      const id = await sendFirst();
      const f = (await waiting(id))!;
      expect((await get('/follow-ups', m).expect(200)).body.waiting).toEqual([]);
      await send('patch', `/follow-ups/${f.id}`, m, {
        scheduledAt: new Date(Date.now() + DAY).toISOString(),
      }).expect(404);
      await send('post', `/follow-ups/${f.id}/cancel`, m).expect(404);
      await send('post', `/follow-ups/${f.id}/prepare`, m).expect(404);
      await send('post', '/stop-contacts', m, { contactId }).expect(404);
      expect((await get('/stop-contacts', m).expect(200)).body).toEqual([]);
      const stop = (await send('post', '/stop-contacts', a, { contactId }).expect(201)).body;
      await send('delete', `/stop-contacts/${stop.id}`, m).expect(404);
      await send('delete', `/stop-contacts/${stop.id}`, a).expect(200);
      expect(await waiting(id)).toBeNull(); // Alice's own stop did cancel it
    });
  });
});
