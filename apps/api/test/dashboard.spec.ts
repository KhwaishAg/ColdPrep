import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { buildFunnel, type StageEvent } from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 1.4 exit condition (§12.6): dashboard counts reconcile with the
 * underlying application events. Plus the ownership boundary on search and on
 * quick-add (NFR-007) and the NFR-011 quick-add paths.
 */
describe('dashboard, funnel and search (step 1.4)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `d-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `d-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/auth') ? next() : parseJson(req, res, next),
    );
    await app.init();
    prisma = app.get(PrismaService);
    a = await signUp(alice);
    m = await signUp(mallory);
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

  /** Creates company + role + application and walks it through the given stages. */
  async function pipeline(
    cookie: string,
    tag: string,
    channel: 'ON_CAMPUS' | 'OFF_CAMPUS',
    stages: string[],
  ) {
    const company = (
      await send('post', '/companies', cookie, {
        name: `${tag} Co ${run}`,
        domain: `${tag}-${run}.example`,
      }).expect(201)
    ).body;
    const opp = (
      await send('post', '/opportunities', cookie, {
        companyId: company.id,
        title: `${tag} role`,
        type: 'INTERNSHIP',
      }).expect(201)
    ).body;
    const application = (
      await send('post', '/applications', cookie, { opportunityId: opp.id, channel }).expect(201)
    ).body;
    for (const toStage of stages) {
      await send('post', `/applications/${application.id}/events`, cookie, { toStage }).expect(201);
    }
    return { company, application };
  }

  describe('counts reconcile with the events (§12.6)', () => {
    it('funnel and pulse match counts computed independently from the raw events', async () => {
      await pipeline(a, 'one', 'OFF_CAMPUS', ['APPLIED']);
      await pipeline(a, 'two', 'OFF_CAMPUS', ['APPLIED', 'ACKNOWLEDGED', 'OA_PPT']);
      await pipeline(a, 'three', 'ON_CAMPUS', [
        'APPLIED',
        'OA_PPT',
        'TECHNICAL_INTERVIEW',
        'OFFER',
      ]);
      await pipeline(a, 'four', 'ON_CAMPUS', ['APPLIED', 'OA_PPT', 'REJECTED']);
      await pipeline(a, 'five', 'OFF_CAMPUS', ['SAVED']);

      // Independent computation: read the events straight from the database and
      // apply the shared rules, rather than trusting the API's own number.
      const user = await prisma.user.findUniqueOrThrow({ where: { email: alice.email } });
      const rows = await prisma.application.findMany({
        where: { userId: user.id },
        select: {
          channel: true,
          events: {
            select: {
              id: true,
              type: true,
              toStage: true,
              occurredAt: true,
              correctsEventId: true,
            },
          },
        },
      });
      const expected = buildFunnel(
        rows.map((r) => ({ channel: r.channel, events: r.events as StageEvent[] })),
      );

      const funnel = (await get('/analytics/funnel', a).expect(200)).body;
      expect(funnel.map((r: { count: number }) => r.count)).toEqual(expected.map((r) => r.count));

      // A hand-checked anchor, so a bug shared by both sides cannot hide:
      // applied: one,two,three,four = 4; offer: three = 1.
      expect(funnel[0].count).toBe(4);
      expect(funnel[4].count).toBe(1);

      const dash = (await get('/analytics/dashboard', a).expect(200)).body;
      expect(dash.pulse.counts.applications).toBe(5);
      expect(dash.pulse.counts.offers).toBe(funnel[4].count);
      expect(dash.pulse.counts.interviews).toBe(funnel[3].count);
      expect(dash.pulse.counts.assessments).toBe(funnel[2].count);
    });

    it('filters the funnel by channel', async () => {
      const onCampus = (await get('/analytics/funnel?channel=ON_CAMPUS', a).expect(200)).body;
      const offCampus = (await get('/analytics/funnel?channel=OFF_CAMPUS', a).expect(200)).body;
      const all = (await get('/analytics/funnel?channel=ALL', a).expect(200)).body;
      expect(onCampus[0].count + offCampus[0].count).toBe(all[0].count);
    });

    it('does not leave a phantom offer after a correction', async () => {
      const { application } = await pipeline(m, 'phantom', 'OFF_CAMPUS', ['APPLIED', 'OFFER']);
      expect((await get('/analytics/funnel', m).expect(200)).body[4].count).toBe(1);

      await send('post', `/applications/${application.id}/events`, m, {
        toStage: 'APPLIED',
        confirmCorrection: true,
      }).expect(201);
      expect((await get('/analytics/funnel', m).expect(200)).body[4].count).toBe(0);
    });

    it('rejects a nonsense channel instead of guessing', async () => {
      await get('/analytics/funnel?channel=NOPE', a).expect(400);
    });
  });

  describe('readiness is honest (UI §10)', () => {
    it('is explainable and names what is not tracked yet', async () => {
      const dash = (await get('/analytics/dashboard', a).expect(200)).body;
      expect(dash.pulse.readiness.components).toHaveLength(2);
      expect(dash.pulse.readiness.pendingInputs).toContain('Preparation progress');
      expect(dash.pulse.readiness.score).toBeGreaterThanOrEqual(0);
      expect(dash.pulse.readiness.score).toBeLessThanOrEqual(100);
    });
  });

  describe('quick-add (NFR-011) and upcoming (UI §11)', () => {
    it('adds an event that then shows as upcoming and as needing attention when it is close', async () => {
      const soon = new Date(Date.now() + 20 * 60 * 60 * 1000).toISOString();
      await send('post', '/calendar/events', a, {
        title: 'Online assessment',
        category: 'ONLINE_ASSESSMENT',
        startsAt: soon,
      }).expect(201);

      const upcoming = (await get('/calendar/events/upcoming', a).expect(200)).body;
      expect(upcoming.some((e: { title: string }) => e.title === 'Online assessment')).toBe(true);

      const dash = (await get('/analytics/dashboard', a).expect(200)).body;
      expect(dash.attention.some((i: { kind: string }) => i.kind === 'event')).toBe(true);
    });

    it('does not show a past event as upcoming', async () => {
      const past = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      await send('post', '/calendar/events', a, {
        title: 'Already happened',
        category: 'PPT',
        startsAt: past,
      }).expect(201);
      const upcoming = (await get('/calendar/events/upcoming', a).expect(200)).body;
      expect(upcoming.some((e: { title: string }) => e.title === 'Already happened')).toBe(false);
    });

    it('refuses an event that ends before it starts', async () => {
      const start = new Date(Date.now() + 3_600_000);
      await send('post', '/calendar/events', a, {
        title: 'Backwards',
        category: 'PPT',
        startsAt: start.toISOString(),
        endsAt: new Date(start.getTime() - 60_000).toISOString(),
      }).expect(400);
    });

    it('adds a task', async () => {
      const task = await send('post', '/tasks', a, {
        title: 'Revise SQL joins',
        category: 'PREPARATION',
        estimateMinutes: 30,
      }).expect(201);
      expect(task.body.title).toBe('Revise SQL joins');
    });

    it('will not attach an event or a task to someone else’s application', async () => {
      const { application } = await pipeline(a, 'private', 'OFF_CAMPUS', ['APPLIED']);
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      await send('post', '/calendar/events', m, {
        title: 'x',
        category: 'PPT',
        startsAt: soon,
        applicationId: application.id,
      }).expect(404);
      await send('post', '/tasks', m, { title: 'x', applicationId: application.id }).expect(404);
    });
  });

  describe('search (UI §8)', () => {
    it('finds your own companies, applications and tasks', async () => {
      const hits = (await get(`/search?q=${encodeURIComponent('Co ' + run)}`, a).expect(200)).body;
      expect(hits.some((h: { kind: string }) => h.kind === 'company')).toBe(true);
      expect(hits.some((h: { kind: string }) => h.kind === 'application')).toBe(true);

      const task = (await get('/search?q=SQL', a).expect(200)).body;
      expect(
        task.some((h: { kind: string; title: string }) => h.kind === 'task' && /SQL/.test(h.title)),
      ).toBe(true);
    });

    it('never shows another student’s records', async () => {
      const hits = (await get(`/search?q=${encodeURIComponent('Co ' + run)}`, m).expect(200)).body;
      // Mallory only has "phantom Co", and must not see Alice's companies.
      expect(
        hits.every(
          (h: { title: string }) => !/^(one|two|three|four|five|private) Co/.test(h.title),
        ),
      ).toBe(true);
      const tasks = (await get('/search?q=SQL', m).expect(200)).body;
      expect(tasks.some((h: { kind: string }) => h.kind === 'task')).toBe(false);
    });

    it('treats the term as data: wildcards and quotes find nothing special', async () => {
      const hits = (
        await get(`/search?q=${encodeURIComponent('\'; DROP TABLE "Company"; --')}`, a).expect(200)
      ).body;
      expect(Array.isArray(hits)).toBe(true);
      expect((await get('/companies', a).expect(200)).body.length).toBeGreaterThan(0);
    });

    it('shows recent applications before anything is typed', async () => {
      const hits = (await get('/search?q=', a).expect(200)).body;
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every((h: { kind: string }) => h.kind === 'application')).toBe(true);
    });
  });

  it('requires a session for every new route', async () => {
    for (const path of [
      '/analytics/dashboard',
      '/analytics/funnel',
      '/search',
      '/calendar/events/upcoming',
      '/tasks',
    ]) {
      await request(app.getHttpServer()).get(path).expect(401);
    }
  });
});
