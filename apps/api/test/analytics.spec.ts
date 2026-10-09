import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { rebuildFunnelEvents, writeMetricSnapshots } from '@coldprep/db';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 2.4 exit conditions (SRS §12.6):
 *   - dashboard counts reconcile with the underlying application events
 *   - funnel metrics can be filtered by on-campus/off-campus and date range
 *   - deleting or correcting a record does not silently corrupt historical data
 *
 * The reconciliation check counts straight from the raw event rows with its own
 * sets of stages, not the shared helpers, so a bug in those cannot hide by being
 * on both sides of the comparison.
 */
describe('placement analytics (step 2.4)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `an-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `an-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';

  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const companyIds = new Map<string, string>();
  const appIds = new Map<string, string>();

  beforeAll(async () => {
    // This spec builds a lot of data over HTTP in a burst, which the per-second rate limit
    // would otherwise reject. The limit is only skippable under NODE_ENV=test.
    process.env.DISABLE_RATE_LIMIT = 'true';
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
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id;

    await seedAlice();
  }, 120_000);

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
  const overview = async (query: string, cookie = a) =>
    (await get(`/analytics/overview${query}`, cookie).expect(200)).body;

  /** Creates an application and walks it through stages on the given days (days ago, oldest first). */
  async function makeApp(
    key: string,
    spec: {
      company: string;
      title: string;
      type?: string;
      channel?: 'ON_CAMPUS' | 'OFF_CAMPUS';
      path: [string, number][];
    },
  ) {
    let companyId = companyIds.get(spec.company);
    if (!companyId) {
      const c = await send('post', '/companies', a, {
        name: spec.company,
        domain: `${spec.company.toLowerCase().replace(/[^a-z0-9]/g, '')}-${run}.example`,
      }).expect(201);
      companyId = c.body.id as string;
      companyIds.set(spec.company, companyId);
    }
    const opp = await send('post', '/opportunities', a, {
      companyId,
      title: spec.title,
      type: spec.type ?? 'INTERNSHIP',
    }).expect(201);
    const created = await send('post', '/applications', a, {
      opportunityId: opp.body.id,
      channel: spec.channel ?? 'OFF_CAMPUS',
    }).expect(201);
    appIds.set(key, created.body.id);
    for (const [toStage, days] of spec.path) {
      await send('post', `/applications/${created.body.id}/events`, a, {
        toStage,
        occurredAt: daysAgo(days),
      }).expect(201);
    }
  }

  async function seedAlice() {
    await makeApp('A1', {
      company: 'Acme',
      title: 'Backend intern',
      path: [
        ['APPLIED', 20],
        ['ACKNOWLEDGED', 15],
        ['TECHNICAL_INTERVIEW', 10],
        ['OFFER', 5],
      ],
    });
    await makeApp('A2', {
      company: 'Acme',
      title: 'Data intern',
      path: [
        ['APPLIED', 18],
        ['ACKNOWLEDGED', 12],
      ],
    });
    await makeApp('A3', { company: 'Globex', title: 'Backend intern', path: [['APPLIED', 25]] });
    await makeApp('A4', {
      company: 'Globex',
      title: 'Analyst',
      type: 'FULL_TIME',
      path: [['APPLIED', 22]],
    });
    await makeApp('A5', {
      company: 'Initech',
      title: 'SDE',
      type: 'FULL_TIME',
      path: [['APPLIED', 21]],
    });
    await makeApp('A6', {
      company: 'Initech',
      title: 'Platform engineer',
      type: 'FULL_TIME',
      path: [['APPLIED', 19]],
    });
    await makeApp('A7', {
      company: 'Epsilon',
      title: 'Associate engineer',
      type: 'FULL_TIME',
      channel: 'ON_CAMPUS',
      path: [
        ['APPLIED', 14],
        ['OA_PPT', 10],
        ['TECHNICAL_INTERVIEW', 6],
      ],
    });
    await makeApp('A8', {
      company: 'ZS',
      title: 'Analyst',
      type: 'FULL_TIME',
      channel: 'ON_CAMPUS',
      path: [
        ['APPLIED', 13],
        ['OA_PPT', 9],
        ['REJECTED', 8],
      ],
    });
    await makeApp('A9', {
      company: 'Oldco',
      title: 'Backend intern',
      path: [
        ['APPLIED', 60],
        ['ACKNOWLEDGED', 55],
      ],
    });
    await makeApp('A10', { company: 'Saved Inc', title: 'Backend intern', path: [['SAVED', 3]] });
  }

  // ---- an independent count, straight from the event rows ---------------------------------
  const RESPONDED = [
    'ACKNOWLEDGED',
    'OA_PPT',
    'TECHNICAL_INTERVIEW',
    'HR_INTERVIEW',
    'OFFER',
    'ACCEPTED',
  ];
  const INTERVIEWED = ['TECHNICAL_INTERVIEW', 'HR_INTERVIEW', 'OFFER', 'ACCEPTED'];
  const OFFERED = ['OFFER', 'ACCEPTED'];
  const SENT = ['APPLIED', 'CONTACTED', ...RESPONDED];

  async function handCount(userId: string, sinceDays?: number) {
    const rows = await prisma.applicationEvent.findMany({
      where: { userId },
      select: {
        id: true,
        applicationId: true,
        toStage: true,
        occurredAt: true,
        correctsEventId: true,
      },
    });
    const superseded = new Set(rows.map((r) => r.correctsEventId).filter(Boolean));
    const byApp = new Map<string, { stage: string; at: Date }[]>();
    for (const r of rows) {
      if (
        !r.toStage ||
        superseded.has(r.id) ||
        r.toStage === 'REJECTED' ||
        r.toStage === 'WITHDRAWN'
      )
        continue;
      byApp.set(r.applicationId, [
        ...(byApp.get(r.applicationId) ?? []),
        { stage: r.toStage, at: r.occurredAt },
      ]);
    }
    const since = sinceDays === undefined ? 0 : Date.now() - sinceDays * 86_400_000;
    let applied = 0,
      responded = 0,
      interviews = 0,
      offers = 0;
    for (const events of byApp.values()) {
      const sentAt = events.filter((e) => SENT.includes(e.stage)).map((e) => e.at.getTime());
      if (sentAt.length === 0) continue;
      if (Math.min(...sentAt) < since) continue;
      applied += 1;
      if (events.some((e) => RESPONDED.includes(e.stage))) responded += 1;
      if (events.some((e) => INTERVIEWED.includes(e.stage))) interviews += 1;
      if (events.some((e) => OFFERED.includes(e.stage))) offers += 1;
    }
    return { applied, responded, interviews, offers };
  }

  describe('the numbers reconcile with the events (§12.6)', () => {
    it('matches a count made straight from the event rows', async () => {
      const body = await overview('?period=30d');
      const hand = await handCount(aliceId, 30);
      expect(body.metrics).toMatchObject(hand);
      // And the hand count is what the data was built to be: 8 sent, 4 replied, 2 interviews, 1 offer.
      expect(hand).toEqual({ applied: 8, responded: 4, interviews: 2, offers: 1 });
    });

    it('agrees with the dashboard over all time, which is built independently of this endpoint', async () => {
      const all = await overview('?period=all');
      const dash = (await get('/analytics/dashboard', a).expect(200)).body;
      expect(all.metrics).toMatchObject({ applied: 9, responded: 5, interviews: 2, offers: 1 });
      expect(dash.pulse.counts.interviews).toBe(all.metrics.interviews);
      expect(dash.pulse.counts.offers).toBe(all.metrics.offers);
      // The dashboard counts the saved-only application among its applications; analytics counts only
      // those actually sent, so the two differ by exactly that one.
      expect(dash.pulse.counts.applications).toBe(all.metrics.applied + 1);
    });

    it('states the rates and the step-to-step conversions from those counts', async () => {
      const { metrics } = await overview('?period=30d');
      expect(metrics.responseRate).toMatchObject({ numerator: 4, denominator: 8, value: 0.5 });
      expect(metrics.interviewRate.value).toBeCloseTo(2 / 8);
      expect(metrics.offerRate.value).toBeCloseTo(1 / 8);
      expect(metrics.applicationToResponse.value).toBeCloseTo(4 / 8);
      expect(metrics.responseToInterview.value).toBeCloseTo(2 / 4);
      expect(metrics.interviewToOffer.value).toBeCloseTo(1 / 2);
    });

    it('draws a funnel and an activity trend that add up to the same figures', async () => {
      const body = await overview('?period=30d');
      const counts = Object.fromEntries(
        body.funnel.map((r: { key: string; count: number }) => [r.key, r.count]),
      );
      expect(counts).toMatchObject({ applied: 8, shortlisted: 4, interview: 2, offer: 1 });
      const sent = body.activity.points.reduce(
        (n: number, p: { applied: number }) => n + p.applied,
        0,
      );
      expect(sent).toBe(8);
      expect(body.activity.bucket).toBe('day');
      expect(body.activity.points).toHaveLength(30);
    });

    it("says every figure comes from the student's own records", async () => {
      expect((await overview('?period=30d')).provenance).toBe('DERIVED');
    });
  });

  describe('filters (FR-074)', () => {
    it('limits to a period, and a longer one reaches further back', async () => {
      const week = await overview('?period=7d');
      expect(week.metrics.applied).toBe(0); // nothing was sent in the last week
      const month = await overview('?period=30d');
      const all = await overview('?period=all');
      expect(month.metrics.applied).toBe(8);
      expect(all.metrics.applied).toBe(9); // the one sent 60 days ago
      expect(all.previous).toBeNull();
      expect(month.previous).not.toBeNull();
    });

    it('takes a custom range, inclusive of its last day', async () => {
      const from = daysAgo(22).slice(0, 10);
      const to = daysAgo(19).slice(0, 10);
      const body = await overview(`?period=custom&from=${from}&to=${to}`);
      // Sent 22, 21, 20 and 19 days ago: A4, A5, A1, A6.
      expect(body.metrics.applied).toBe(4);
    });

    it('splits on-campus from off-campus', async () => {
      const on = await overview('?period=30d&channel=ON_CAMPUS');
      const off = await overview('?period=30d&channel=OFF_CAMPUS');
      expect(on.metrics).toMatchObject({ applied: 2, interviews: 1, offers: 0 });
      expect(off.metrics).toMatchObject({ applied: 6, interviews: 1, offers: 1 });
      // The comparison always shows both sides, whatever the channel filter says.
      const sides = Object.fromEntries(
        on.channels.map((c: { channel: string; metrics: { applied: number } }) => [
          c.channel,
          c.metrics.applied,
        ]),
      );
      expect(sides).toEqual({ ON_CAMPUS: 2, OFF_CAMPUS: 6 });
    });

    it('filters by company and by role', async () => {
      const acme = await overview(`?period=30d&companyId=${companyIds.get('Acme')}`);
      expect(acme.metrics).toMatchObject({ applied: 2, responded: 2, offers: 1 });
      const backend = await overview('?period=30d&role=backend');
      expect(backend.metrics.applied).toBe(2); // A1 and A3; A9 is outside the period
      const both = await overview(`?period=30d&companyId=${companyIds.get('Acme')}&role=data`);
      expect(both.metrics.applied).toBe(1);
    });

    it('breaks response down by company and by role type', async () => {
      const body = await overview('?period=30d');
      const acme = body.byCompany.find((r: { label: string }) => r.label === 'Acme');
      expect(acme).toMatchObject({ applied: 2, responded: 2 });
      const types = Object.fromEntries(
        body.byType.map((r: { label: string; applied: number; responded: number }) => [
          r.label,
          [r.responded, r.applied],
        ]),
      );
      expect(types).toEqual({ INTERNSHIP: [2, 3], FULL_TIME: [2, 5] });
    });

    it('rejects a nonsense period and offers the companies it can filter by', async () => {
      await get('/analytics/overview?period=forever', a).expect(400);
      const body = await overview('?period=30d');
      expect(body.companies.map((c: { name: string }) => c.name)).toEqual(
        expect.arrayContaining(['Acme', 'Epsilon', 'Globex', 'Initech', 'Oldco', 'ZS']),
      );
    });
  });

  describe('campus assessments (FR-071)', () => {
    it('counts assessments received, attempted and cleared from the drives', async () => {
      const fresh = await send('post', '/campus/drives', a, {
        companyName: 'Drive Co',
        domain: `driveco-${run}.example`,
        role: 'Engineer',
        driveDate: daysAgo(5).slice(0, 10),
        rules: [],
      }).expect(201);
      const withEvent = await send('post', `/campus/drives/${fresh.body.id}/events`, a, {
        type: 'ONLINE_ASSESSMENT',
        startsAt: daysAgo(4),
        attendance: 'ATTENDED',
      }).expect(201);
      const stage = withEvent.body.stages.find(
        (s: { kind: string }) => s.kind === 'ONLINE_ASSESSMENT',
      );
      await send('post', `/campus/stages/${stage.id}/outcome`, a, { outcome: 'CLEARED' }).expect(
        200,
      );

      const body = await overview('?period=30d');
      expect(body.oa).toMatchObject({ oasReceived: 1, oasAttempted: 1, oasCleared: 1 });
      expect(body.oa.clearance.value).toBe(1);
      // Off-campus only has no campus assessments.
      expect((await overview('?period=30d&channel=OFF_CAMPUS')).oa.oasReceived).toBe(0);
    });
  });

  describe('corrections and deletions leave history intact (§12.6)', () => {
    it('a correction leaves no phantom offer, and removes no event', async () => {
      const before = await overview('?period=30d');
      expect(before.metrics.offers).toBe(1);
      const eventsBefore = await prisma.applicationEvent.count({
        where: { applicationId: appIds.get('A1') },
      });

      // Move A1 back from OFFER to a final interview: a correction.
      await send('post', `/applications/${appIds.get('A1')}/events`, a, {
        toStage: 'HR_INTERVIEW',
        confirmCorrection: true,
      }).expect(201);

      const after = await overview('?period=30d');
      expect(after.metrics.offers).toBe(0);
      expect(after.funnel.find((r: { key: string }) => r.key === 'offer').count).toBe(0);
      expect(after.metrics.interviews).toBe(2); // still reached the interview stage
      // Nothing was deleted: the correction is one more event, and the original is still there.
      expect(
        await prisma.applicationEvent.count({ where: { applicationId: appIds.get('A1') } }),
      ).toBe(eventsBefore + 1);
      expect(await handCount(aliceId, 30)).toMatchObject({ offers: 0 });
    });

    it('archiving hides an application from lists but not from history', async () => {
      const before = await overview('?period=30d');
      const list = (id: string) =>
        get('/applications', a).then((r) => (r.body as { id: string }[]).some((x) => x.id === id));
      expect(await list(appIds.get('A2') as string)).toBe(true);
      await send('patch', `/applications/${appIds.get('A2')}/archive`, a, {
        isArchived: true,
      }).expect(200);
      expect(await list(appIds.get('A2') as string)).toBe(false);
      expect((await overview('?period=30d')).metrics.applied).toBe(before.metrics.applied); // still counted
      await send('patch', `/applications/${appIds.get('A2')}/archive`, a, {
        isArchived: false,
      }).expect(200);
    });

    it('deleting a company removes its applications from the figures and nothing else', async () => {
      const before = await overview('?period=30d');
      const refused = await send('delete', `/companies/${companyIds.get('Globex')}`, a).expect(409);
      expect(refused.body.message).toMatch(/also deletes 2 applications and their history/);
      await send('delete', `/companies/${companyIds.get('Globex')}?withHistory=true`, a).expect(
        204,
      );
      const after = await overview('?period=30d');
      expect(after.metrics.applied).toBe(before.metrics.applied - 2); // A3 and A4
      expect(after.metrics.interviews).toBe(before.metrics.interviews);
      // The remaining figures still reconcile with what is left in the event rows.
      expect(after.metrics).toMatchObject(await handCount(aliceId, 30));
    });
  });

  describe('what the data is telling you (UI §29)', () => {
    it('reports observations with the real numbers, never a generic statement', async () => {
      const body = await overview('?period=30d');
      expect(body.insights.length).toBeGreaterThan(0);
      for (const insight of body.insights as { text: string; evidence: string }[]) {
        expect(insight.text).toMatch(/\d/);
        expect(insight.evidence.length).toBeGreaterThan(0);
      }
    });

    it('says what it is waiting for when there is too little data', async () => {
      const empty = await overview('?period=30d', m);
      expect(empty.metrics.applied).toBe(0);
      expect(empty.insights).toHaveLength(1);
      expect(empty.insights[0].text).toContain('at least 5 applications');
      expect(empty.insights[0].text).toContain('you have 0');
    });
  });

  describe('preparation activity', () => {
    it('draws study time and finished tasks by week', async () => {
      await send('post', '/tasks/study-sessions', a, { minutes: 90, startedAt: daysAgo(2) }).expect(
        201,
      );
      const body = await overview('?period=30d');
      const hours = body.preparation.reduce((n: number, w: { hours: number }) => n + w.hours, 0);
      expect(hours).toBeGreaterThanOrEqual(1.5);
    });
  });

  describe('snapshots and the funnel log', () => {
    it('rebuilds FunnelEvent from the history, and it agrees with the live figures', async () => {
      await rebuildFunnelEvents(prisma as never, aliceId);
      const live = await overview('?period=all');
      const count = (type: string) =>
        prisma.funnelEvent.count({ where: { userId: aliceId, type: type as never } });
      expect(await count('INTERVIEW_REACHED')).toBe(live.metrics.interviews);
      expect(await count('OFFER_RECEIVED')).toBe(live.metrics.offers);
      expect(await count('RESPONSE_RECEIVED')).toBe(live.metrics.responded);
      expect(await count('REJECTED')).toBe(1); // A8

      // Rebuilding again changes nothing: it is a projection, not an accumulation.
      const total = await prisma.funnelEvent.count({ where: { userId: aliceId } });
      await rebuildFunnelEvents(prisma as never, aliceId);
      expect(await prisma.funnelEvent.count({ where: { userId: aliceId } })).toBe(total);
    });

    it('stores the headline figures once per window, however often the job runs', async () => {
      await writeMetricSnapshots(prisma as never, aliceId);
      const first = await prisma.metricSnapshot.count({ where: { userId: aliceId } });
      await writeMetricSnapshots(prisma as never, aliceId);
      expect(await prisma.metricSnapshot.count({ where: { userId: aliceId } })).toBe(first);

      const res = await get('/analytics/snapshots?metric=response_rate', a).expect(200);
      const overall = res.body.find(
        (s: { dimensions: object }) => Object.keys(s.dimensions).length === 0,
      );
      const live = await overview('?period=30d');
      expect(Number(overall.value)).toBeCloseTo(live.metrics.responseRate.value);
      expect(overall).toMatchObject({
        provenance: 'DERIVED',
        numerator: live.metrics.responseRate.numerator,
      });
    });

    it('queues a refresh as a background job and returns at once', async () => {
      const res = await send('post', '/analytics/refresh', a).expect(202);
      expect(res.body).toMatchObject({ queue: 'analytics' });
      expect(res.body.jobId).toBeTruthy();
    });
  });

  describe('ownership (NFR-007)', () => {
    it("never mixes one student's data into another's figures", async () => {
      const theirs = await overview('?period=all', m);
      expect(theirs.metrics.applied).toBe(0);
      expect(theirs.companies).toEqual([]);
      // Alice's company id means nothing to Mallory: it simply matches nothing.
      const probe = await overview(`?period=all&companyId=${companyIds.get('Acme')}`, m);
      expect(probe.metrics.applied).toBe(0);
      expect((await get('/analytics/snapshots', m).expect(200)).body).toEqual([]);
    });
  });
});
