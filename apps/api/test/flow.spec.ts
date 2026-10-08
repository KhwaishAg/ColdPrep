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
} from '@coldprep/integrations';
import { DraftRunner, ReplyClassifierRunner } from '@coldprep/ingestion';
import type { DraftRequest } from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { env } from '../src/config/config.module';
import { IntegrationKit } from '../src/integrations/integration-kit';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * SRS §14 and the end of Phase 4: the whole path, in one test, through the real API and the
 * same runners the worker uses, with a fake mailbox in place of Gmail.
 *
 *   create application → draft email → approve → send → sync reply → confirm status
 *   → the student records the result → analytics follow
 *
 * Each step checks what the step before it left behind, so a break anywhere shows where.
 */
interface QueuedJob {
  queue: string;
  name: string;
  userId: string;
  idempotencyKey?: string;
  data: Record<string, unknown>;
}

describe('the placement flow, end to end (SRS 14)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `flow-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  let a = '';
  let aliceId = '';
  const domain = `flowco-${run}.example`;
  const queued: QueuedJob[] = [];
  const fakes = createFakeRegistries();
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
    const res = await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', 'http://localhost:3000')
      .send(alice)
      .expect(200);
    const cookies = res.headers['set-cookie'];
    a = (Array.isArray(cookies) ? cookies : [cookies]).map((c) => c.split(';')[0]).join('; ');
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: alice.email } });
    await app.close();
  });

  const get = (path: string) => request(app.getHttpServer()).get(path).set('Cookie', a);
  const send = (method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) =>
    request(app.getHttpServer())[method](path).set('Cookie', a).send(body);
  async function connect(capability: 'MAIL_SEND' | 'MAIL_READ') {
    const start = await send('post', '/integrations/google/connect', { capability }).expect(201);
    const state = new URL(start.body.authUrl).searchParams.get('state') as string;
    await request(app.getHttpServer())
      .get('/integrations/google/callback')
      .query({ code: 'code-google', state })
      .set('Cookie', a)
      .redirects(0);
  }

  it('runs from an application to a recorded result', async () => {
    // ---- 1. the student, their email connected for sending and for reading replies ----
    await send('patch', '/me/profile', {
      degree: 'B.Tech',
      branch: 'CSE',
      graduationYear: 2027,
    }).expect(200);
    const project = (
      await send('post', '/me/projects', {
        name: 'Ticket router',
        description: 'Routes helpdesk tickets.',
        stack: ['Python'],
        metrics: ['Cut triage time from 3 hours to 25 minutes'],
      }).expect(201)
    ).body;
    await send('post', '/me/skills', {
      skillName: 'Python',
      proficiency: 'ADVANCED',
      projectIds: [project.id],
    }).expect(201);
    await connect('MAIL_SEND');
    await connect('MAIL_READ');

    // ---- 2. create the application ------------------------------------------------------
    const company = (await send('post', '/companies', { name: 'Flow Co', domain }).expect(201))
      .body;
    const opportunity = (
      await send('post', '/opportunities', {
        companyId: company.id,
        title: 'Backend Intern',
        type: 'INTERNSHIP',
      }).expect(201)
    ).body;
    const contact = (
      await send('post', `/companies/${company.id}/contacts`, {
        name: 'Rahul Sharma',
        role: 'Lead',
        email: `rahul@${domain}`,
      }).expect(201)
    ).body;
    const application = (
      await send('post', '/applications', {
        opportunityId: opportunity.id,
        channel: 'OFF_CAMPUS',
      }).expect(201)
    ).body;
    expect(application.stage).toBe('DISCOVERED');

    // ---- 3. draft the email: queued by the API, written by the worker --------------------
    const drafting = await send('post', '/outreach/draft', {
      opportunityId: opportunity.id,
      contactId: contact.id,
      useAi: false,
    }).expect(202);
    expect(drafting.body.jobId).toBeTruthy();
    const draftJob = queued.pop() as QueuedJob;
    expect(draftJob.queue).toBe('ai');
    const written = await new DraftRunner({ db: prisma, llm: null }).run(
      (draftJob.data as { request: DraftRequest }).request,
      { userId: aliceId },
    );
    const outreachId = written.outreachId;
    const composer = (await get(`/outreach/${outreachId}`).expect(200)).body;
    expect(composer.status).toBe('DRAFT');
    expect(composer.draft.body).toContain('Hi Rahul,');
    expect(composer.issues.filter((i: { severity: string }) => i.severity === 'FIX')).toEqual([]);

    // ---- 4. approve it: nothing goes until the second, confirming call ----------------------
    const prepared = (await send('post', `/outreach/${outreachId}/send/prepare`).expect(200)).body;
    expect(prepared).toMatchObject({ to: { email: `rahul@${domain}` } });
    expect(fakes.mail.GOOGLE.sent).toHaveLength(0);
    await send('post', `/outreach/${outreachId}/send`, { token: prepared.token }).expect(202);
    expect(fakes.mail.GOOGLE.sent).toHaveLength(0); // approved and queued; not yet sent

    // ---- 5. send: the worker sends and records it --------------------------------------------
    const sendJob = queued.pop() as QueuedJob;
    expect(sendJob.queue).toBe('mail-send');
    const sent = await sender.send({
      userId: aliceId,
      outreachId: sendJob.data.outreachId as string,
      idempotencyKey: sendJob.data.idempotencyKey as string,
      isLastAttempt: true,
    });
    expect(sent.outcome).toBe('SENT');
    const outreach = await prisma.outreach.findUniqueOrThrow({ where: { id: outreachId } });
    expect(outreach).toMatchObject({ status: 'SENT' });
    expect(outreach.providerThreadId).toBeTruthy();
    const record = await prisma.emailMessage.findFirstOrThrow({ where: { outreachId } });
    expect(record).toMatchObject({
      direction: 'OUTBOUND',
      providerThreadId: outreach.providerThreadId,
    });
    // The application is now contacted, and a follow-up is waiting (not sent).
    const contacted = (await get(`/applications/${application.id}`).expect(200)).body;
    expect(contacted.stage).toBe('CONTACTED');
    expect(await prisma.followUp.count({ where: { outreachId, status: 'SCHEDULED' } })).toBe(1);

    // ---- 6. a reply arrives; the next look reads it and suggests what it means ------------------
    fakes.readers.GOOGLE.deliver({
      providerMessageId: `reply-${run}`,
      providerThreadId: outreach.providerThreadId as string,
      subject: 'Re: Backend Intern',
      fromEmail: `rahul@${domain}`,
      fromName: 'Rahul Sharma',
      toEmails: ['student@example.test'],
      ccEmails: [],
      sentAt: new Date(),
      bodyText:
        'Thanks for reaching out, Alice. We would like to schedule a call with the team next week.',
    });
    await send('post', '/inbox/sync').expect(202);
    const syncJob = queued.pop() as QueuedJob;
    expect(syncJob.queue).toBe('mail-sync');
    const looked = await sync.sync({ userId: aliceId, isLastAttempt: true });
    expect(looked).toMatchObject({ outcome: 'DONE', result: { stored: 1, replies: 1 } });
    await new ReplyClassifierRunner({ db: prisma, llm: null }).classify({ userId: aliceId });

    const inbox = (await get('/inbox').expect(200)).body;
    expect(inbox.threads).toHaveLength(1);
    expect(inbox.threads[0]).toMatchObject({
      company: { id: company.id },
      application: { id: application.id },
      suggestion: { classification: 'INTERVIEW', status: 'PENDING', ambiguous: false },
    });
    // Nothing has changed yet, and the follow-up is no longer wanted.
    expect((await get(`/applications/${application.id}`).expect(200)).body.stage).toBe('CONTACTED');
    expect(await prisma.followUp.count({ where: { outreachId, status: 'SCHEDULED' } })).toBe(0);
    expect(await prisma.followUp.findFirstOrThrow({ where: { outreachId } })).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'REPLIED',
    });

    // ---- 7. confirm the status ------------------------------------------------------------------
    const suggestion = inbox.threads[0].suggestion;
    const confirmed = await send('post', `/inbox/suggestions/${suggestion.id}/confirm`, {}).expect(
      200,
    );
    expect(confirmed.body.moved).toBe('TECHNICAL_INTERVIEW');
    const after = (await get(`/applications/${application.id}`).expect(200)).body;
    expect(after.stage).toBe('TECHNICAL_INTERVIEW');
    const timeline = (after.events as { type: string; toStage: string | null }[]).map(
      (e) => e.type,
    );
    expect(timeline).toEqual(
      expect.arrayContaining(['CREATED', 'OUTREACH_SENT', 'REPLY_RECEIVED', 'STAGE_CHANGED']),
    );
    expect((await prisma.outreach.findUniqueOrThrow({ where: { id: outreachId } })).status).toBe(
      'REPLIED',
    );
    expect(
      (await get(`/inbox/applications/${application.id}/emails`).expect(200)).body.map(
        (m: { direction: string }) => m.direction,
      ),
    ).toEqual(['OUTBOUND', 'INBOUND']);

    // ---- 8. the student records the result, and the analytics follow -------------------------
    const before = (await get('/analytics/dashboard').expect(200)).body.pulse.counts;
    expect(before).toMatchObject({ applications: 1, interviews: 1, offers: 0 });
    await send('post', `/applications/${application.id}/events`, { toStage: 'OFFER' }).expect(201);
    const final = (await get('/analytics/dashboard').expect(200)).body;
    expect(final.pulse.counts).toMatchObject({ applications: 1, interviews: 1, offers: 1 });
    expect(final.attention.some((x: { kind: string }) => x.kind === 'offer')).toBe(true);
  });
});
