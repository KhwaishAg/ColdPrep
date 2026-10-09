import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { DEFAULT_TARGET_MINUTES, wordingHash, type WordingItem } from '@coldprep/shared';
import { SuggestionWordingRunner } from '@coldprep/ingestion';
import type { LlmPort } from '@coldprep/ai';
import { AppModule } from '../src/app.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 5.3 exit condition: a new plan for an upcoming interview reflects weaknesses recorded
 * earlier (FR-064). Also overriding and deleting suggestions (FR-065), suggested daily tasks,
 * Placement Readiness completed with preparation and history (UI 10) and the observations that
 * use memory (UI 29). Ownership throughout (NFR-007).
 */
interface Plan {
  id: string;
  title: string;
  isAiSuggested: boolean;
  topics: {
    progressId: string;
    topicId: string;
    name: string;
    category: string;
    targetMinutes: number;
    because: { weaknessId: string; label: string; occurrences: number; severity: string }[];
  }[];
  adaptation: {
    topicId: string;
    name: string;
    category: string;
    targetMinutes: number;
    because: { label: string }[];
  }[];
}

interface Suggestion {
  key: string;
  source: 'EVENT' | 'WEAKNESS';
  title: string;
  minutes: number;
  reason: string;
  priority: string;
}

describe('adaptive plans (step 5.3)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const mk = (n: string) => ({
    email: `ada-${n}-${run}@example.test`,
    password: 'correct-horse-battery',
    name: n,
  });
  const users = { alice: mk('alice'), bob: mk('bob'), mallory: mk('mallory'), cara: mk('cara') };
  let a = '';
  let m = '';
  let aliceId = '';
  let appId = '';
  let graphTopic = '';
  const queued: { queue: string; data: { kind?: string; items?: WordingItem[] } }[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JobsService)
      .useValue({
        enqueue: (args: { queue: string; data: { kind?: string; items?: WordingItem[] } }) => {
          queued.push({ queue: args.queue, data: args.data });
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
    a = await signUp(users.alice);
    m = await signUp(users.mallory);
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: users.alice.email } })).id;
    ({ appId } = await makeApplication(a, 'Ada Co', 'Backend Intern'));
    graphTopic = (await prisma.topic.findFirstOrThrow({ where: { slug: 'graphs' } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'ada-', endsWith: `-${run}@example.test` } },
    });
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

  async function makeApplication(cookie: string, company: string, title: string) {
    const c = (await send('post', '/companies', cookie, { name: company }).expect(201)).body.id;
    const o = (
      await send('post', '/opportunities', cookie, {
        companyId: c,
        title,
        type: 'INTERNSHIP',
      }).expect(201)
    ).body.id;
    const id = (
      await send('post', '/applications', cookie, {
        opportunityId: o,
        channel: 'OFF_CAMPUS',
      }).expect(201)
    ).body.id;
    return { companyId: c as string, appId: id as string };
  }

  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const record = (cookie: string, applicationId: string, body: Record<string, unknown> = {}) =>
    send('post', '/memory/rounds', cookie, {
      applicationId,
      type: 'TECHNICAL_INTERVIEW',
      occurredAt: daysAgo(2),
      ...body,
    }).expect(201);
  const plan = async (id: string, cookie = a): Promise<Plan> =>
    (await get(`/preparation/plans/${id}`, cookie).expect(200)).body;
  const topicOf = (p: Plan, name: string) => p.topics.find((t) => t.name === name)!;

  // ---- a new plan reflects weaknesses recorded earlier (the exit condition) --------------------------------

  describe('a new plan', () => {
    it('starts as the round usually does when nothing has been recorded', async () => {
      const lone = await signUp(users.cara);
      const p = (
        await send('post', '/preparation/plans', lone, { roundKind: 'TECHNICAL' }).expect(201)
      ).body as Plan;
      expect(p.isAiSuggested).toBe(false);
      expect(p.topics.every((t) => t.because.length === 0)).toBe(true);
      expect(topicOf(p, 'Graphs').targetMinutes).toBe(DEFAULT_TARGET_MINUTES.DSA);
    });

    it('gives a topic a recorded weakness is about a larger target, and says why', async () => {
      await record(a, appId, {
        weaknesses: [{ label: 'Graph traversal', severity: 'CRITICAL' }],
      });
      await record(a, appId, {
        occurredAt: daysAgo(1),
        weaknesses: [{ label: 'graph TRAVERSAL' }],
      });
      const p = (
        await send('post', '/preparation/plans', a, {
          applicationId: appId,
          roundKind: 'TECHNICAL',
        }).expect(201)
      ).body as Plan;
      // Critical (3) and seen twice (2): six units of pull, 15% each.
      expect(topicOf(p, 'Graphs').targetMinutes).toBe(285);
      expect(topicOf(p, 'Graphs').because).toEqual([
        expect.objectContaining({ label: 'Graph traversal', occurrences: 2, severity: 'CRITICAL' }),
      ]);
      expect(topicOf(p, 'Hashing').targetMinutes).toBe(DEFAULT_TARGET_MINUTES.DSA);
      expect(topicOf(p, 'Hashing').because).toEqual([]);
      expect(p.isAiSuggested).toBe(true);
    });

    it('ties a weakness to the topic the student gave it, whatever its words', async () => {
      const w = (await get('/memory', a).expect(200)).body.weaknesses.find(
        (x: { label: string }) => x.label === 'Graph traversal',
      );
      await send('patch', `/memory/weaknesses/${w.id}`, a, {
        topicId: (await prisma.topic.findFirstOrThrow({ where: { slug: 'trees' } })).id,
      }).expect(200);
      const p = (
        await send('post', '/preparation/plans', a, { roundKind: 'TECHNICAL' }).expect(201)
      ).body as Plan;
      expect(topicOf(p, 'Trees').because.map((b) => b.label)).toEqual(['Graph traversal']);
      expect(topicOf(p, 'Graphs').because).toEqual([]);
      await send('patch', `/memory/weaknesses/${w.id}`, a, { topicId: graphTopic }).expect(200);
    });

    it('does not shape a plan the student picked the topics for, or that asked not to be shaped', async () => {
      const picked = (
        await send('post', '/preparation/plans', a, { topicIds: [graphTopic] }).expect(201)
      ).body as Plan;
      expect(picked.isAiSuggested).toBe(false);
      expect(picked.topics[0]!.targetMinutes).toBe(DEFAULT_TARGET_MINUTES.DSA);
      const plain = (
        await send('post', '/preparation/plans', a, {
          roundKind: 'TECHNICAL',
          adapt: false,
        }).expect(201)
      ).body as Plan;
      expect(plain.isAiSuggested).toBe(false);
      expect(topicOf(plain, 'Graphs').targetMinutes).toBe(DEFAULT_TARGET_MINUTES.DSA);
    });

    it('adds a topic the round does not usually cover when a weakness is about it and the round could call for it', async () => {
      await send('post', '/memory/weaknesses', a, {
        label: 'Cache invalidation',
        severity: 'MODERATE',
      }).expect(201);
      const w = await send('post', '/memory/weaknesses', a, {
        label: 'System design explanation',
        severity: 'CRITICAL',
      }).expect(201);
      expect(w.body.occurrences).toBe(1);
      const general = (
        await send('post', '/preparation/plans', a, { roundKind: 'GENERAL' }).expect(201)
      ).body as Plan;
      const added = general.topics.filter((t) => t.category === 'SYSTEM_DESIGN');
      expect(added.length).toBeGreaterThan(0);
      expect(added.length).toBeLessThanOrEqual(2);
      expect(added[0]!.because.map((b) => b.label)).toContain('System design explanation');
      // An HR round could not call for it.
      const hr = (await send('post', '/preparation/plans', a, { roundKind: 'HR' }).expect(201))
        .body as Plan;
      expect(hr.topics.some((t) => t.category === 'SYSTEM_DESIGN')).toBe(false);
    });

    it('ignores a weakness that is resolved', async () => {
      const l = await signUp(users.bob);
      const x = await makeApplication(l, 'Bob Co', 'Intern');
      await record(l, x.appId, {
        weaknesses: [{ label: 'Graph traversal', severity: 'CRITICAL' }],
      });
      const before = (
        await send('post', '/preparation/plans', l, { roundKind: 'TECHNICAL' }).expect(201)
      ).body as Plan;
      expect(topicOf(before, 'Graphs').targetMinutes).toBeGreaterThan(DEFAULT_TARGET_MINUTES.DSA);
      const w = (await get('/memory', l).expect(200)).body.weaknesses[0];
      await send('patch', `/memory/weaknesses/${w.id}`, l, { resolved: true }).expect(200);
      const after = (
        await send('post', '/preparation/plans', l, { roundKind: 'TECHNICAL' }).expect(201)
      ).body as Plan;
      expect(topicOf(after, 'Graphs').targetMinutes).toBe(DEFAULT_TARGET_MINUTES.DSA);
      expect(after.isAiSuggested).toBe(false);
      // And the reason on the older plan goes with it.
      expect(topicOf(await plan(before.id, l), 'Graphs').because).toEqual([]);
    });
  });

  // ---- overriding and deleting suggestions (FR-065) -----------------------------------------------------------

  describe('overriding a suggestion', () => {
    let p: Plan;

    beforeAll(async () => {
      p = (
        await send('post', '/preparation/plans', a, { roundKind: 'HR', adapt: false }).expect(201)
      ).body;
    });

    it('offers topics the weaknesses are about that the plan lacks, with reasons', async () => {
      const read = await plan(p.id);
      const names = read.adaptation.map((x) => x.name);
      expect(names).toContain('Graphs');
      expect(
        read.adaptation.find((x) => x.name === 'Graphs')!.because.map((b) => b.label),
      ).toContain('Graph traversal');
      expect(read.adaptation.every((x) => x.targetMinutes >= DEFAULT_TARGET_MINUTES.DSA)).toBe(
        true,
      );
    });

    it('adds only what the student accepts, with the raised target', async () => {
      const adopted = (
        await send('post', `/preparation/plans/${p.id}/adopt`, a, {
          topicIds: [graphTopic],
        }).expect(201)
      ).body as Plan;
      expect(topicOf(adopted, 'Graphs').targetMinutes).toBe(285);
      expect(adopted.isAiSuggested).toBe(true);
      expect(adopted.adaptation.some((x) => x.name === 'Graphs')).toBe(false);
      // The rest stayed out.
      expect(adopted.topics.length).toBe(p.topics.length + 1);
    });

    it('lets any suggested topic be removed, and takes away the whole plan on request', async () => {
      const read = await plan(p.id);
      const g = topicOf(read, 'Graphs');
      const removed = await send('delete', `/preparation/progress/${g.progressId}`, a).expect(200);
      expect(removed.body.topics.some((t: { name: string }) => t.name === 'Graphs')).toBe(false);
      await send('delete', `/preparation/plans/${p.id}`, a).expect(204);
    });

    it('refuses a topic that is not suggested, and nothing at all for another student', async () => {
      const fresh = (
        await send('post', '/preparation/plans', a, { roundKind: 'HR', adapt: false }).expect(201)
      ).body as Plan;
      const trees = (await prisma.topic.findFirstOrThrow({ where: { slug: 'linked-lists' } })).id;
      await send('post', `/preparation/plans/${fresh.id}/adopt`, a, { topicIds: [trees] }).expect(
        400,
      );
      await send('post', `/preparation/plans/${fresh.id}/adopt`, a, { topicIds: [] }).expect(400);
      await send('post', `/preparation/plans/${fresh.id}/adopt`, m, {
        topicIds: [graphTopic],
      }).expect(404);
    });
  });

  // ---- suggested tasks for today ----------------------------------------------------------------------------

  describe('suggested tasks', () => {
    let sug: Suggestion[];

    it('come from the next interviews first, then from the weaknesses that came up most, three at most', async () => {
      await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Technical interview',
          category: 'INTERVIEW',
          startsAt: new Date(Date.now() + 2 * 86_400_000),
          applicationId: appId,
        },
      });
      sug = (await get('/preparation/suggestions', a).expect(200)).body.suggestions;
      expect(sug.length).toBeLessThanOrEqual(3);
      expect(sug[0]).toMatchObject({ source: 'EVENT' });
      expect(sug[0]!.title).toMatch(/^Study .+ for Ada Co$/);
      expect(sug[0]!.reason).toMatch(/Ada Co technical interview is .*still to do/);
      expect(sug[0]!.minutes).toBeGreaterThanOrEqual(20);
      expect(sug[0]!.minutes).toBeLessThanOrEqual(60);
      const w = sug.find((s) => s.source === 'WEAKNESS')!;
      expect(w.title).toMatch(/^Practise: /);
      expect(w.reason).toMatch(/You noted this in \d+ rounds?/);
    });

    it('make a real task only when taken, marked as suggested, due today, with the reason on it', async () => {
      const w = sug.find((s) => s.source === 'WEAKNESS')!;
      const board = async () =>
        (await get('/tasks/board', a).expect(200)).body.columns.flatMap(
          (c: { tasks: { title: string }[] }) => c.tasks,
        );
      expect((await board()).some((t: { title: string }) => t.title === w.title)).toBe(false);

      const taken = (
        await send('post', '/preparation/suggestions/accept', a, { key: w.key }).expect(201)
      ).body;
      expect(taken).toMatchObject({
        title: w.title,
        category: 'PREPARATION',
        isAiSuggested: true,
        estimateMinutes: w.minutes,
      });
      expect(taken.description).toBe(w.reason);
      expect(new Date(taken.dueAt).toDateString()).toBe(new Date().toDateString());
      expect((await board()).some((t: { title: string }) => t.title === w.title)).toBe(true);

      // It is not suggested again, and a key that is not a suggestion is refused.
      const after = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      expect(after.some((s) => s.key === w.key)).toBe(false);
      await send('post', '/preparation/suggestions/accept', a, { key: w.key }).expect(404);
      await send('post', '/preparation/suggestions/accept', a, { key: 'weakness:nonsense' }).expect(
        404,
      );
      await send('post', '/preparation/suggestions/accept', a, { key: '' }).expect(400);
    });

    it('can be declined, and the weakness comes back only after it has come up again', async () => {
      const list = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      const w = list.find((s) => s.source === 'WEAKNESS')!;
      expect(w).toBeTruthy();
      await send('post', '/preparation/suggestions/dismiss', a, { key: w.key }).expect(200);
      const later = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      expect(later.some((s) => s.key === w.key)).toBe(false);

      // The same weakness in another round: it is a repeat, so it is worth asking again.
      const label = w.title.replace('Practise: ', '');
      await record(a, appId, { occurredAt: daysAgo(0), weaknesses: [{ label }] });
      const again = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      expect(again.some((s) => s.key === w.key)).toBe(true);
    });

    it('does not suggest what is already an open task', async () => {
      const list = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      const w = list.find((s) => s.source === 'WEAKNESS')!;
      await send('post', '/tasks', a, {
        title: w.title.toUpperCase(),
        category: 'PREPARATION',
      }).expect(201);
      const after = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      expect(after.some((s) => s.key === w.key)).toBe(false);
    });

    it('are the student’s own: another student sees none of them and cannot answer them', async () => {
      const mine = (await get('/preparation/suggestions', a).expect(200)).body
        .suggestions as Suggestion[];
      expect((await get('/preparation/suggestions', m).expect(200)).body.suggestions).toEqual([]);
      if (mine[0]) {
        await send('post', '/preparation/suggestions/accept', m, { key: mine[0].key }).expect(404);
        await send('post', '/preparation/suggestions/dismiss', m, { key: mine[0].key }).expect(404);
      }
    });
  });

  // ---- Placement Readiness (UI 10) ------------------------------------------------------------------------------------

  describe('readiness', () => {
    it('counts preparation and the next assessments, and names what has no data yet', async () => {
      const l = await signUp({
        ...users.bob,
        email: `ada-ready-${run}@example.test`,
        name: 'Ready',
      });
      const x = await makeApplication(l, 'Ready Co', 'Intern');
      const before = (await get('/analytics/dashboard', l).expect(200)).body.pulse.readiness;
      expect(before.components.map((c: { key: string }) => c.key)).toEqual(['breadth', 'depth']);
      expect(before.pendingInputs).toEqual(['Preparation progress', 'Historical performance']);
      expect(before.notes[0]).toMatch(/Nothing is coming up/);

      // An interview in a week with nothing prepared drags it down, which is the point.
      const uid = (
        await prisma.user.findUniqueOrThrow({ where: { email: `ada-ready-${run}@example.test` } })
      ).id;
      await prisma.calendarEvent.create({
        data: {
          userId: uid,
          title: 'Interview',
          category: 'INTERVIEW',
          startsAt: new Date(Date.now() + 5 * 86_400_000),
          applicationId: x.appId,
        },
      });
      const withEvent = (await get('/analytics/dashboard', l).expect(200)).body.pulse.readiness;
      const upcoming = withEvent.components.find((c: { key: string }) => c.key === 'upcoming');
      expect(upcoming).toMatchObject({ value: 0, detail: 'Ready Co not prepared' });

      // A plan with study counts as preparation, and brings the interview up.
      const p = (
        await send('post', '/preparation/plans', l, {
          applicationId: x.appId,
          roundKind: 'TECHNICAL',
          adapt: false,
        }).expect(201)
      ).body as Plan;
      await send('post', `/preparation/plans/${p.id}/sessions`, l, {
        topicId: p.topics[0]!.topicId,
        minutes: 60,
      }).expect(201);
      const withPlan = (await get('/analytics/dashboard', l).expect(200)).body.pulse.readiness;
      const prep = withPlan.components.find((c: { key: string }) => c.key === 'preparation');
      expect(prep.value).toBeGreaterThan(0);
      expect(withPlan.pendingInputs).toEqual(['Historical performance']);
      expect(
        withPlan.components.reduce((t: number, c: { weight: number }) => t + c.weight, 0),
      ).toBeGreaterThanOrEqual(99);
    });

    it('counts how recorded rounds went once there are three with a result', async () => {
      const l = await signUp({ ...users.bob, email: `ada-hist-${run}@example.test`, name: 'Hist' });
      const x = await makeApplication(l, 'Hist Co', 'Intern');
      for (const outcome of ['CLEARED', 'NOT_CLEARED']) await record(l, x.appId, { outcome });
      const two = (await get('/analytics/dashboard', l).expect(200)).body.pulse.readiness;
      expect(two.pendingInputs).toContain('Historical performance');
      await record(l, x.appId, { outcome: 'CLEARED' });
      const three = (await get('/analytics/dashboard', l).expect(200)).body.pulse.readiness;
      expect(three.pendingInputs).not.toContain('Historical performance');
      expect(three.components.find((c: { key: string }) => c.key === 'history')).toMatchObject({
        value: 67,
        detail: '2 of 3 cleared',
      });
    });
  });

  // ---- observations that use memory (UI 29) ------------------------------------------------------------------------------

  describe('observations', () => {
    it('say what keeps coming back and what has been studied about it, from the records', async () => {
      const l = await signUp({ ...users.bob, email: `ada-obs-${run}@example.test`, name: 'Obs' });
      const x = await makeApplication(l, 'Obs Co', 'Intern');
      for (const [confidence, outcome] of [
        ['HIGH', 'CLEARED'],
        ['HIGH', 'CLEARED'],
        ['LOW', 'NOT_CLEARED'],
        ['MEDIUM', 'NOT_CLEARED'],
      ]) {
        await record(l, x.appId, {
          confidence,
          outcome,
          weaknesses: [{ label: 'Graph traversal' }],
        });
      }
      const insights = (await get('/analytics/overview?period=all', l).expect(200)).body
        .insights as {
        id: string;
        text: string;
        evidence: string;
      }[];
      const byId = Object.fromEntries(insights.map((i) => [i.id, i]));
      expect(byId['repeated-weakness']!.text).toBe(
        '“Graph traversal” has come up in 4 of your 4 recorded rounds.',
      );
      expect(byId['confidence-outcome']!.text).toBe(
        'Rounds you felt confident about were cleared 2 of 2, against 0 of 2 for the others.',
      );
      expect(byId['weakness-study-gap']!.text).toBe(
        '“Graph traversal” has come up 4 times, and you have logged 0 minutes on Graphs in the last 30 days.',
      );
    });

    it('say nothing about memory without records', async () => {
      const ids = (
        (await get('/analytics/overview?period=all', m).expect(200)).body.insights as {
          id: string;
        }[]
      ).map((i) => i.id);
      expect(ids).not.toContain('repeated-weakness');
      expect(ids).not.toContain('confidence-outcome');
    });
  });
  // ---- a model rewords why a task is suggested (FR-064) --------------------------------------------------

  describe('model wording', () => {
    const fake = (
      make: (suggestions: WordingItem[]) => { key: string; text: string }[],
    ): LlmPort => ({
      provider: 'fake',
      isConfigured: () => true,
      complete: (request) => {
        const given = JSON.parse(
          (request.untrustedContext?.[0]?.text.match(/\[\{"key".*\]/s) ?? ['[]'])[0],
        ) as WordingItem[];
        return Promise.resolve({
          output: (
            request.outputSchema.safeParse({ items: make(given) }) as { success: true; data: never }
          ).data,
          meta: { promptDigest: 'x', inputTokens: 1, outputTokens: 1, latencyMs: 1, attempts: 1 },
        } as never);
      },
    });
    let me = '';
    let meId = '';
    let items: WordingItem[] = [];
    const meEmail = `ada-word-${run}@example.test`;
    const sayFacts = (given: WordingItem[]) =>
      given.map((g) => ({ key: g.key, text: `${g.facts[0]}. ${g.facts[1]}.` }));
    const runner = (llm: LlmPort | null, modelName = 'fake-1') =>
      new SuggestionWordingRunner({ db: prisma as never, llm, modelName });

    beforeAll(async () => {
      me = await signUp({ ...users.bob, email: meEmail, name: 'Word' });
      meId = (await prisma.user.findUniqueOrThrow({ where: { email: meEmail } })).id;
      const x = await makeApplication(me, 'Word Co', 'Intern');
      await record(me, x.appId, {
        weaknesses: [{ label: 'Graph traversal', severity: 'CRITICAL' }],
      });
    });

    it('shows the rules sentence first, says it is theirs, and asks for a wording with the facts', async () => {
      queued.length = 0;
      const first = (await get('/preparation/suggestions', me).expect(200)).body;
      expect(first.suggestions[0]).toMatchObject({ wording: 'RULES' });
      expect(first.suggestions[0].reason).toBe(first.suggestions[0].ruleReason);
      expect(first.wordingPending).toBe(true);
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({ queue: 'ai', data: { kind: 'SUGGESTION_WORDING' } });
      items = queued[0]!.data.items!;
      expect(items[0]!.facts.join(' ')).toMatch(/Graph traversal/);
      // The facts are all it is given: nothing about the student beyond the weakness.
      expect(JSON.stringify(items)).not.toMatch(/@|Word Co/);
    });

    it('uses a sentence that only says the facts, and marks it as the model’s', async () => {
      const done = await runner(fake(sayFacts)).run({ userId: meId, items });
      expect(done).toEqual({ kept: items.length, dropped: 0 });
      const after = (await get('/preparation/suggestions', me).expect(200)).body;
      expect(after.suggestions[0]).toMatchObject({ wording: 'AI' });
      expect(after.suggestions[0].reason).toContain('It came up in 1 round');
      expect(after.suggestions[0].reason).not.toBe(after.suggestions[0].ruleReason);
      expect(after.wordingPending).toBe(false);
      const job = await prisma.aIJob.findFirst({
        where: { userId: meId, kind: 'PREPARATION_SUGGESTION' },
      });
      expect(job).toMatchObject({ status: 'SUCCEEDED', promptVersion: 'suggestion-wording@1' });
    });

    it('drops a sentence that adds a number, a name or a link, and keeps the rules own', async () => {
      await prisma.suggestionWording.deleteMany({ where: { userId: meId } });
      for (const text of [
        'You noted Graph traversal and it came up in 7 rounds, so do it today.',
        'You noted Graph traversal, and Google asks about it a lot in interviews.',
        'See https://example.com for Graph traversal practice and more.',
        'Too short.',
      ]) {
        const llm = fake((given) => given.map((g) => ({ key: g.key, text })));
        const done = await runner(llm).run({ userId: meId, items });
        expect(done.kept).toBe(0);
      }
      expect(await prisma.suggestionWording.count({ where: { userId: meId } })).toBe(0);
      const body = (await get('/preparation/suggestions', me).expect(200)).body;
      expect(body.suggestions[0].wording).toBe('RULES');
    });

    it('stops using a wording when the facts behind it have changed', async () => {
      await runner(fake(sayFacts)).run({ userId: meId, items });
      const before = (await get('/preparation/suggestions', me).expect(200)).body;
      expect(before.suggestions[0].wording).toBe('AI');
      // Another round: it has now come up twice, so what was written about it no longer fits.
      const apps = (await get('/applications', me).expect(200)).body as { id: string }[];
      await record(me, apps[0]!.id, {
        occurredAt: daysAgo(0),
        weaknesses: [{ label: 'Graph traversal' }],
      });
      const changed = (await get('/preparation/suggestions', me).expect(200)).body;
      expect(changed.suggestions[0]).toMatchObject({ wording: 'RULES' });
      expect(wordingHash(items[0]!)).not.toBe(
        wordingHash({ title: items[0]!.title, facts: changed.suggestions[0].facts }),
      );
    });

    it('does nothing without a model or with AI turned off', async () => {
      expect(await runner(null).run({ userId: meId, items })).toEqual({ kept: 0, dropped: 0 });
      await prisma.studentProfile.upsert({
        where: { userId: meId },
        create: { userId: meId, aiEnabled: false },
        update: { aiEnabled: false },
      });
      queued.length = 0;
      const off = (await get('/preparation/suggestions', me).expect(200)).body;
      expect(off.wordingPending).toBe(false);
      expect(queued).toHaveLength(0);
      const llm = fake((given) => given.map((g) => ({ key: g.key, text: 'x'.repeat(40) })));
      expect(await runner(llm).run({ userId: meId, items })).toEqual({ kept: 0, dropped: 0 });
    });

    it('keeps another student wording out of reach', async () => {
      await prisma.suggestionWording.deleteMany({ where: { userId: meId } });
      await prisma.suggestionWording.create({
        data: {
          userId: meId,
          key: items[0]!.key,
          factsHash: wordingHash(items[0]!),
          text: 'A sentence for another student only, nothing more.',
          modelVersion: 'm',
          promptVersion: 'p',
        },
      });
      const body = (await get('/preparation/suggestions', m).expect(200)).body;
      expect(JSON.stringify(body)).not.toContain('another student only');
    });
  });
});
