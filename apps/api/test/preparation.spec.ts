import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { DEFAULT_TARGET_MINUTES } from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 5.1 exit condition (SRS 12.5): a preparation plan can be linked to a company or
 * application and shows topic progress. Also FR-060 (plans per company, role or round), FR-061
 * (the topics), FR-054 (progress comes from study time, including finished tasks) and
 * ownership (NFR-007).
 */
interface PlanBody {
  id: string;
  title: string;
  status: string;
  progress: number;
  company: { id: string; name: string } | null;
  application: { id: string; title: string } | null;
  roleFocus: string | null;
  topics: {
    progressId: string;
    topicId: string;
    name: string;
    category: string;
    progress: number;
    loggedMinutes: number;
    targetMinutes: number;
    confidence: string | null;
  }[];
  checklist: { id: string; label: string; isDone: boolean; doneAt: string | null }[];
  categories: { category: string; label: string; progress: number }[];
  recentSessions: { minutes: number; topic: string | null }[];
}

describe('preparation (step 5.1)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `prep-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `prep-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';
  let companyId = '';
  let appId = '';
  let otherAppId = '';
  let oppId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JobsService)
      .useValue({
        enqueue: (args: { queue: string }) =>
          Promise.resolve({ jobId: randomUUID(), queue: args.queue, status: 'QUEUED' }),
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

    companyId = (await send('post', '/companies', a, { name: 'Prep Co' }).expect(201)).body.id;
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
    const other = (await send('post', '/companies', a, { name: 'Other Co' }).expect(201)).body.id;
    const otherOpp = (
      await send('post', '/opportunities', a, {
        companyId: other,
        title: 'Data Intern',
        type: 'INTERNSHIP',
      }).expect(201)
    ).body.id;
    otherAppId = (
      await send('post', '/applications', a, {
        opportunityId: otherOpp,
        channel: 'OFF_CAMPUS',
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

  const plan = async (id: string, cookie = a): Promise<PlanBody> =>
    (await get(`/preparation/plans/${id}`, cookie).expect(200)).body;
  const topicIn = (p: PlanBody, category: string) => p.topics.find((t) => t.category === category)!;

  // ---- the catalogue and making a plan ---------------------------------------------------

  describe('plans (FR-060, FR-061)', () => {
    it('lists the topics a student can prepare, with the short names the screens use', async () => {
      const topics = (await get('/preparation/topics', a).expect(200)).body as {
        category: string;
        categoryLabel: string;
        name: string;
      }[];
      const categories = new Set(topics.map((t) => t.category));
      for (const c of [
        'DSA',
        'SQL',
        'OOP',
        'OPERATING_SYSTEMS',
        'DBMS',
        'PROJECTS',
        'BEHAVIOURAL',
      ]) {
        expect(categories.has(c)).toBe(true);
      }
      expect(topics.find((t) => t.category === 'OPERATING_SYSTEMS')?.categoryLabel).toBe('OS');
    });

    it('is made for an application: the company and role come with it, with the topics its round calls for', async () => {
      const res = await send('post', '/preparation/plans', a, {
        applicationId: appId,
        roundKind: 'TECHNICAL',
      }).expect(201);
      const p = res.body as PlanBody;
      expect(p).toMatchObject({
        title: 'Prep Co — technical interview preparation',
        status: 'ACTIVE',
        progress: 0,
        company: { id: companyId, name: 'Prep Co' },
        application: { id: appId, title: 'Backend Intern' },
        roleFocus: 'Backend Intern',
      });
      const categories = new Set(p.topics.map((t) => t.category));
      expect([...categories].sort()).toEqual([
        'DBMS',
        'DSA',
        'OOP',
        'OPERATING_SYSTEMS',
        'PROJECTS',
        'SQL',
      ]);
      expect(topicIn(p, 'DSA').targetMinutes).toBe(DEFAULT_TARGET_MINUTES.DSA);
      // Nothing is done yet, and nothing is made up.
      expect(p.topics.every((t) => t.loggedMinutes === 0 && t.progress === 0)).toBe(true);
      expect(p.checklist.map((c) => c.label)).toEqual(
        expect.arrayContaining([
          'Read what Prep Co does and what the role needs',
          'Prepare a two-minute introduction',
        ]),
      );
    });

    it('can be for a company alone, or just a round, with a name of the student’s choosing', async () => {
      const forCompany = (
        await send('post', '/preparation/plans', a, {
          companyId,
          roundKind: 'HR',
          title: 'My HR plan',
        }).expect(201)
      ).body as PlanBody;
      expect(forCompany).toMatchObject({
        title: 'My HR plan',
        company: { id: companyId },
        application: null,
      });
      expect([...new Set(forCompany.topics.map((t) => t.category))].sort()).toEqual([
        'BEHAVIOURAL',
        'PROJECTS',
      ]);

      const bare = (await send('post', '/preparation/plans', a, { roundKind: 'OA' }).expect(201))
        .body as PlanBody;
      expect(bare.title).toBe('online assessment preparation');
      expect(bare.company).toBeNull();
      await send('delete', `/preparation/plans/${forCompany.id}`, a).expect(204);
      await send('delete', `/preparation/plans/${bare.id}`, a).expect(204);
    });

    it('can start from the topics the student picks', async () => {
      const topics = (await get('/preparation/topics', a).expect(200)).body as {
        id: string;
        slug: string;
      }[];
      const pick = topics.filter((t) => ['sql-joins', 'trees'].includes(t.slug)).map((t) => t.id);
      const p = (await send('post', '/preparation/plans', a, { topicIds: pick }).expect(201))
        .body as PlanBody;
      expect(p.topics.map((t) => t.topicId).sort()).toEqual([...pick].sort());
      await send('delete', `/preparation/plans/${p.id}`, a).expect(204);
    });

    it('refuses what makes no sense', async () => {
      await send('post', '/preparation/plans', a, { topicIds: ['x'.repeat(25)] }).expect(400);
      await send('post', '/preparation/plans', a, { roundKind: 'MAGIC' }).expect(400);
      await send('post', '/preparation/plans', a, { applicationId: 'nonsense' }).expect(400);
      await send('post', '/preparation/plans', a, { title: 'x'.repeat(200) }).expect(400);
    });
  });

  // ---- progress comes from study time (FR-054) ---------------------------------------------------

  describe('progress', () => {
    let p: PlanBody;

    beforeAll(async () => {
      // Time studied before the plan began does not count towards it.
      const dsa = (await get('/preparation/topics', a).expect(200)).body.find(
        (t: { category: string }) => t.category === 'DSA',
      ) as { id: string };
      await prisma.studySession.create({
        data: {
          userId: aliceId,
          topicId: dsa.id,
          minutes: 500,
          startedAt: new Date(Date.now() - 3 * 86_400_000),
          endedAt: new Date(Date.now() - 3 * 86_400_000 + 500 * 60_000),
        },
      });
      p = (
        await send('post', '/preparation/plans', a, {
          applicationId: appId,
          roundKind: 'TECHNICAL',
        }).expect(201)
      ).body;
    });

    it('starts at nothing, however much was studied before the plan', async () => {
      expect(p.progress).toBe(0);
      expect(topicIn(p, 'DSA').loggedMinutes).toBe(0);
    });

    it('rises as study is logged against a topic, as a share of its target', async () => {
      const dsa = topicIn(p, 'DSA');
      const res = await send('post', `/preparation/plans/${p.id}/sessions`, a, {
        topicId: dsa.topicId,
        minutes: 90,
        notes: 'Two pointers',
      }).expect(201);
      const after = res.body as PlanBody;
      expect(topicIn(after, 'DSA')).toMatchObject({
        loggedMinutes: 90,
        targetMinutes: 150,
        progress: 60,
      });
      expect(after.recentSessions[0]).toMatchObject({ minutes: 90 });
      // The plan as a whole is a share of all the minutes asked: 90 of everything.
      const asked = after.topics.reduce((s, t) => s + t.targetMinutes, 0);
      expect(after.progress).toBe(Math.round((100 * 90) / asked));
    });

    it('never goes past the whole of a topic, but keeps the time', async () => {
      const dsa = topicIn(await plan(p.id), 'DSA');
      const after = (
        await send('post', `/preparation/plans/${p.id}/sessions`, a, {
          topicId: dsa.topicId,
          minutes: 100,
        }).expect(201)
      ).body as PlanBody;
      expect(topicIn(after, 'DSA')).toMatchObject({ loggedMinutes: 190, progress: 100 });
      // Extra time on one topic does not make up for another: the plan counts only up to targets.
      const asked = after.topics.reduce((s, t) => s + t.targetMinutes, 0);
      expect(after.progress).toBe(Math.round((100 * 150) / asked));
    });

    it('counts a task finished for the topic, as a study session does, and loses it if reopened', async () => {
      const sql = topicIn(await plan(p.id), 'SQL');
      const before = sql.loggedMinutes;
      const task = (
        await send('post', '/tasks', a, {
          title: 'Window functions practice',
          category: 'PREPARATION',
          topicId: sql.topicId,
          estimateMinutes: 45,
        }).expect(201)
      ).body;
      expect(topicIn(await plan(p.id), 'SQL').loggedMinutes).toBe(before);
      await send('post', `/tasks/${task.id}/complete`, a, { done: true }).expect(200);
      expect(topicIn(await plan(p.id), 'SQL')).toMatchObject({
        loggedMinutes: before + 45,
        progress: Math.round((100 * 45) / DEFAULT_TARGET_MINUTES.SQL),
      });
      await send('post', `/tasks/${task.id}/complete`, a, { done: false }).expect(200);
      expect(topicIn(await plan(p.id), 'SQL').loggedMinutes).toBe(before);
    });

    it('counts time logged from the board for the same topic', async () => {
      const oop = topicIn(await plan(p.id), 'OOP');
      await send('post', '/tasks/study-sessions', a, { topicId: oop.topicId, minutes: 30 }).expect(
        201,
      );
      expect(topicIn(await plan(p.id), 'OOP')).toMatchObject({ loggedMinutes: 30, progress: 25 });
    });

    it('only accepts time for a topic the plan has', async () => {
      const topics = (await get('/preparation/topics', a).expect(200)).body as {
        id: string;
        category: string;
      }[];
      const outside = topics.find((t) => t.category === 'APTITUDE')!;
      const refused = await send('post', `/preparation/plans/${p.id}/sessions`, a, {
        topicId: outside.id,
        minutes: 30,
      }).expect(400);
      expect(refused.body.message).toMatch(/not in this plan/);
      for (const minutes of [0, 601, 1.5]) {
        await send('post', `/preparation/plans/${p.id}/sessions`, a, {
          topicId: topicIn(p, 'DSA').topicId,
          minutes,
        }).expect(400);
      }
    });

    it('keeps its cached columns in step with what is worked out', async () => {
      const read = await plan(p.id);
      const row = await prisma.topicProgress.findUniqueOrThrow({
        where: { id: topicIn(read, 'DSA').progressId },
      });
      expect(row).toMatchObject({ progress: 100, loggedMinutes: 190 });
      expect(row.lastStudiedAt).toBeTruthy();
    });

    it('changes with the target the student sets for a topic, and refuses a silly one', async () => {
      const dsa = topicIn(await plan(p.id), 'DSA');
      const res = await send('patch', `/preparation/progress/${dsa.progressId}`, a, {
        targetMinutes: 380,
      }).expect(200);
      expect(topicIn(res.body, 'DSA')).toMatchObject({
        targetMinutes: 380,
        loggedMinutes: 190,
        progress: 50,
      });
      for (const targetMinutes of [5, 5000, 20.5]) {
        await send('patch', `/preparation/progress/${dsa.progressId}`, a, { targetMinutes }).expect(
          400,
        );
      }
      await send('patch', `/preparation/progress/${dsa.progressId}`, a, {
        targetMinutes: 150,
      }).expect(200);
    });

    it('records how confident the student feels, which they can clear', async () => {
      const dbms = topicIn(await plan(p.id), 'DBMS');
      const set = await send('patch', `/preparation/progress/${dbms.progressId}`, a, {
        confidence: 'LOW',
      }).expect(200);
      expect(topicIn(set.body, 'DBMS').confidence).toBe('LOW');
      const cleared = await send('patch', `/preparation/progress/${dbms.progressId}`, a, {
        confidence: null,
      }).expect(200);
      expect(topicIn(cleared.body, 'DBMS').confidence).toBeNull();
      await send('patch', `/preparation/progress/${dbms.progressId}`, a, {
        confidence: 'SURE',
      }).expect(400);
    });

    it('can have topics added and taken away', async () => {
      const topics = (await get('/preparation/topics', a).expect(200)).body as {
        id: string;
        category: string;
      }[];
      const extra = topics.find((t) => t.category === 'SYSTEM_DESIGN')!;
      const added = await send('post', `/preparation/plans/${p.id}/topics`, a, {
        topicId: extra.id,
        targetMinutes: 200,
      }).expect(201);
      expect(topicIn(added.body, 'SYSTEM_DESIGN').targetMinutes).toBe(200);
      await send('post', `/preparation/plans/${p.id}/topics`, a, { topicId: extra.id }).expect(409);
      await send('post', `/preparation/plans/${p.id}/topics`, a, {
        topicId: 'x'.repeat(25),
      }).expect(400);
      const removed = await send(
        'delete',
        `/preparation/progress/${topicIn(added.body, 'SYSTEM_DESIGN').progressId}`,
        a,
      ).expect(200);
      expect(
        removed.body.topics.some((t: { category: string }) => t.category === 'SYSTEM_DESIGN'),
      ).toBe(false);
    });
  });

  // ---- the checklist (UI 16) -------------------------------------------------------------------

  describe('the checklist', () => {
    it('can be added to, ticked off and unticked, edited and removed', async () => {
      const p = (
        await send('post', '/preparation/plans', a, { companyId, roundKind: 'HR' }).expect(201)
      ).body as PlanBody;
      const added = (
        await send('post', `/preparation/plans/${p.id}/checklist`, a, {
          label: 'Iron the shirt',
        }).expect(201)
      ).body as PlanBody;
      const item = added.checklist.at(-1)!;
      expect(item).toMatchObject({ label: 'Iron the shirt', isDone: false, doneAt: null });

      const done = (
        await send('patch', `/preparation/checklist/${item.id}`, a, { isDone: true }).expect(200)
      ).body as PlanBody;
      expect(done.checklist.find((c) => c.id === item.id)).toMatchObject({ isDone: true });
      expect(done.checklist.find((c) => c.id === item.id)?.doneAt).toBeTruthy();
      const undone = (
        await send('patch', `/preparation/checklist/${item.id}`, a, {
          isDone: false,
          label: 'Iron two shirts',
        }).expect(200)
      ).body as PlanBody;
      expect(undone.checklist.find((c) => c.id === item.id)).toMatchObject({
        label: 'Iron two shirts',
        isDone: false,
        doneAt: null,
      });

      const removed = (await send('delete', `/preparation/checklist/${item.id}`, a).expect(200))
        .body as PlanBody;
      expect(removed.checklist.some((c) => c.id === item.id)).toBe(false);
      await send('post', `/preparation/plans/${p.id}/checklist`, a, { label: '   ' }).expect(400);
      await send('delete', `/preparation/plans/${p.id}`, a).expect(204);
    });
  });

  // ---- the plan for a company or an application (SRS 12.5) ----------------------------------------------

  describe('on the company and application pages', () => {
    it('finds the plans linked to an application, or to its company, and none for another', async () => {
      const forApp = (await get(`/preparation/for?applicationId=${appId}`, a).expect(200))
        .body as PlanBody[];
      expect(forApp.length).toBeGreaterThanOrEqual(1);
      expect(forApp.every((x) => x.company?.id === companyId)).toBe(true);
      const forCompany = (await get(`/preparation/for?companyId=${companyId}`, a).expect(200))
        .body as PlanBody[];
      expect(forCompany.length).toBeGreaterThanOrEqual(forApp.length);
      const none = (await get(`/preparation/for?applicationId=${otherAppId}`, a).expect(200))
        .body as PlanBody[];
      expect(none).toEqual([]);
      await get('/preparation/for', a).expect(400);
    });

    it('shows each with its topic progress', async () => {
      const [first] = (await get(`/preparation/for?applicationId=${appId}`, a).expect(200))
        .body as PlanBody[];
      expect(first?.topics.length).toBeGreaterThan(0);
      expect(first?.categories.map((c) => c.label)).toContain('DSA');
    });

    it('does not show an archived plan, and shows a paused one', async () => {
      const p = (
        await send('post', '/preparation/plans', a, {
          applicationId: appId,
          roundKind: 'HR',
        }).expect(201)
      ).body as PlanBody;
      await send('patch', `/preparation/plans/${p.id}`, a, { status: 'ARCHIVED' }).expect(200);
      const ids = (
        (await get(`/preparation/for?applicationId=${appId}`, a).expect(200)).body as PlanBody[]
      ).map((x) => x.id);
      expect(ids).not.toContain(p.id);
      await send('patch', `/preparation/plans/${p.id}`, a, { status: 'PAUSED' }).expect(200);
      const again = (
        (await get(`/preparation/for?applicationId=${appId}`, a).expect(200)).body as PlanBody[]
      ).map((x) => x.id);
      expect(again).toContain(p.id);
      await send('delete', `/preparation/plans/${p.id}`, a).expect(204);
    });
  });

  // ---- the hub (UI 26) ---------------------------------------------------------------------------------------

  describe('the hub', () => {
    it('adds up what is done across the plans being worked on, once for each topic', async () => {
      const hub = (await get('/preparation', a).expect(200)).body;
      expect(hub.overall).toBeGreaterThan(0);
      const dsa = hub.categories.find((c: { category: string }) => c.category === 'DSA');
      expect(dsa).toMatchObject({ label: 'DSA', progress: expect.any(Number) });
      expect(hub.weekMinutes).toBeGreaterThanOrEqual(90 + 100 + 30);
      expect(hub.plans.length).toBeGreaterThan(0);
    });

    it('does not count a topic twice when two plans have it', async () => {
      const before = (await get('/preparation', a).expect(200)).body;
      const dup = (
        await send('post', '/preparation/plans', a, { companyId, roundKind: 'TECHNICAL' }).expect(
          201,
        )
      ).body as PlanBody;
      const after = (await get('/preparation', a).expect(200)).body;
      // The new plan's topics are the same topics, with nothing studied since it began: the
      // bars must not fall because a second plan covers them.
      const dsaBefore = before.categories.find((c: { category: string }) => c.category === 'DSA');
      const dsaAfter = after.categories.find((c: { category: string }) => c.category === 'DSA');
      expect(dsaAfter.topics).toBe(dsaBefore.topics);
      expect(dsaAfter.progress).toBeGreaterThanOrEqual(dsaBefore.progress);
      await send('delete', `/preparation/plans/${dup.id}`, a).expect(204);
    });

    it('leaves out a plan that is paused or finished', async () => {
      const lone = await signUp({
        email: `prep-lone-${run}@example.test`,
        password: 'correct-horse-battery',
        name: 'Lone',
      });
      const p = (await send('post', '/preparation/plans', lone, { roundKind: 'HR' }).expect(201))
        .body as PlanBody;
      const topic = p.topics[0]!;
      await send('post', `/preparation/plans/${p.id}/sessions`, lone, {
        topicId: topic.topicId,
        minutes: 90,
      }).expect(201);
      expect((await get('/preparation', lone).expect(200)).body.overall).toBeGreaterThan(0);
      await send('patch', `/preparation/plans/${p.id}`, lone, { status: 'PAUSED' }).expect(200);
      const hub = (await get('/preparation', lone).expect(200)).body;
      expect(hub.overall).toBe(0);
      expect(hub.categories).toEqual([]);
      expect(hub.plans).toHaveLength(1); // still listed, as history
      await prisma.user.deleteMany({ where: { email: `prep-lone-${run}@example.test` } });
    });

    it('says what is coming, how far off, and what to prepare first for it', async () => {
      const when = new Date(Date.now() + 3 * 86_400_000);
      const event = await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Technical interview',
          category: 'INTERVIEW',
          startsAt: when,
          applicationId: appId,
        },
      });
      const hub = (await get('/preparation', a).expect(200)).body;
      const next = hub.upcoming.find((u: { id: string }) => u.id === event.id);
      expect(next).toMatchObject({
        away: '3 days',
        round: 'TECHNICAL',
        company: { name: 'Prep Co' },
        application: { id: appId },
      });
      expect(next.planId).toBeTruthy();
      // Only one of the ten DSA topics is done, so most of DSA is still to do, and a technical round leans on it most.
      const labels = next.priorities.map((x: { label: string }) => x.label);
      expect(labels).toHaveLength(3);
      expect(labels[0]).toBe('DSA');
      expect(next.priorities[0].remainingMinutes).toBe(
        10 * DEFAULT_TARGET_MINUTES.DSA - DEFAULT_TARGET_MINUTES.DSA,
      );
    });

    it('works out priorities from the kind of round when there is no plan yet', async () => {
      const event = await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Online assessment',
          category: 'ONLINE_ASSESSMENT',
          startsAt: new Date(Date.now() + 86_400_000),
          applicationId: otherAppId,
        },
      });
      const next = (await get('/preparation', a).expect(200)).body.upcoming.find(
        (u: { id: string }) => u.id === event.id,
      );
      expect(next).toMatchObject({ away: 'Tomorrow', round: 'OA', planId: null });
      expect(next.priorities.map((x: { label: string }) => x.label)).toContain('DSA');
    });

    it('leaves out what has gone, and what is more than a month away', async () => {
      const past = await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Old',
          category: 'INTERVIEW',
          startsAt: new Date(Date.now() - 86_400_000),
        },
      });
      const far = await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Far',
          category: 'INTERVIEW',
          startsAt: new Date(Date.now() + 60 * 86_400_000),
        },
      });
      const task = await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'A task',
          category: 'TASK',
          startsAt: new Date(Date.now() + 86_400_000),
        },
      });
      const ids = (await get('/preparation', a).expect(200)).body.upcoming.map(
        (u: { id: string }) => u.id,
      );
      for (const e of [past, far, task]) expect(ids).not.toContain(e.id);
    });
  });

  // ---- changing and deleting ---------------------------------------------------------------------------------

  describe('changing and deleting', () => {
    it('renames, dates and notes a plan, and refuses an empty name', async () => {
      const p = (
        await send('post', '/preparation/plans', a, { companyId, roundKind: 'HR' }).expect(201)
      ).body as PlanBody;
      const date = new Date(Date.now() + 10 * 86_400_000).toISOString();
      const res = await send('patch', `/preparation/plans/${p.id}`, a, {
        title: 'HR at Prep Co',
        targetDate: date,
        notes: 'Ask about the team',
      }).expect(200);
      expect(res.body).toMatchObject({ title: 'HR at Prep Co', notes: 'Ask about the team' });
      expect(new Date(res.body.targetDate).toISOString()).toBe(date);
      await send('patch', `/preparation/plans/${p.id}`, a, { title: '  ' }).expect(400);
      await send('patch', `/preparation/plans/${p.id}`, a, { status: 'DONE' }).expect(400);
      const cleared = await send('patch', `/preparation/plans/${p.id}`, a, {
        targetDate: null,
        notes: null,
      }).expect(200);
      expect(cleared.body.targetDate).toBeNull();
      await send('delete', `/preparation/plans/${p.id}`, a).expect(204);
    });

    it('deleting a plan keeps the study time, which still happened', async () => {
      const p = (await send('post', '/preparation/plans', a, { roundKind: 'HR' }).expect(201))
        .body as PlanBody;
      const topic = p.topics[0]!;
      await send('post', `/preparation/plans/${p.id}/sessions`, a, {
        topicId: topic.topicId,
        minutes: 20,
      }).expect(201);
      await send('delete', `/preparation/plans/${p.id}`, a).expect(204);
      await get(`/preparation/plans/${p.id}`, a).expect(404);
      expect(
        await prisma.studySession.count({
          where: { userId: aliceId, topicId: topic.topicId, minutes: 20 },
        }),
      ).toBeGreaterThanOrEqual(1);
    });
  });

  // ---- ownership (NFR-007) ----------------------------------------------------------------------------------------

  describe('ownership', () => {
    it('another student cannot see, change, log to or delete a plan, or link one to what is not theirs', async () => {
      const p = (
        await send('post', '/preparation/plans', a, {
          applicationId: appId,
          roundKind: 'OA',
        }).expect(201)
      ).body as PlanBody;
      const topic = p.topics[0]!;
      await get(`/preparation/plans/${p.id}`, m).expect(404);
      await send('patch', `/preparation/plans/${p.id}`, m, { title: 'Mine now' }).expect(404);
      await send('delete', `/preparation/plans/${p.id}`, m).expect(404);
      await send('post', `/preparation/plans/${p.id}/sessions`, m, {
        topicId: topic.topicId,
        minutes: 30,
      }).expect(404);
      await send('post', `/preparation/plans/${p.id}/topics`, m, { topicId: topic.topicId }).expect(
        404,
      );
      await send('post', `/preparation/plans/${p.id}/checklist`, m, { label: 'x' }).expect(404);
      await send('patch', `/preparation/progress/${topic.progressId}`, m, {
        targetMinutes: 30,
      }).expect(404);
      await send('delete', `/preparation/progress/${topic.progressId}`, m).expect(404);
      await send('patch', `/preparation/checklist/${p.checklist[0]!.id}`, m, {
        isDone: true,
      }).expect(404);
      await send('delete', `/preparation/checklist/${p.checklist[0]!.id}`, m).expect(404);
      await send('post', '/preparation/plans', m, { applicationId: appId }).expect(404);
      await send('post', '/preparation/plans', m, { companyId }).expect(404);
      await get(`/preparation/for?applicationId=${appId}`, m).expect(404);
      const hub = (await get('/preparation', m).expect(200)).body;
      expect(hub.plans).toEqual([]);
      expect(hub.upcoming).toEqual([]);
      expect(hub.overall).toBe(0);
      // And nothing of Alice's changed.
      expect((await plan(p.id)).title).toBe(p.title);
    });
  });
});
