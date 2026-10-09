import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 5.2 exit condition (SRS 12.5): an assessment record stores questions and lessons and
 * appears in the application history. Also FR-062 (questions, confidence, mistakes, lessons),
 * FR-063 (repeated weaknesses aggregated across records) and ownership (NFR-007).
 */
interface Round {
  id: string;
  title: string;
  type: string;
  typeLabel: string;
  confidence: string | null;
  outcome: string;
  mistakes: string | null;
  application: { id: string; title: string };
  company: { name: string };
  questions: {
    id: string;
    text: string;
    wasSolved: boolean | null;
    topic: { id: string } | null;
  }[];
  lessons: { id: string; text: string }[];
  weaknesses: {
    id: string;
    label: string;
    severity: string;
    occurrences: number;
    repeated: boolean;
  }[];
}

interface Weakness {
  id: string;
  label: string;
  severity: string;
  occurrences: number;
  repeated: boolean;
  resolvedAt: string | null;
  evidence: { assessmentId: string | null; round: string; roundDeleted?: boolean }[];
}

describe('placement memory (step 5.2)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `mem-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `mem-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';
  let appId = '';
  let secondAppId = '';
  let dsaTopic = '';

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

    appId = await makeApplication('Mem Co', 'Backend Intern');
    secondAppId = await makeApplication('Other Mem Co', 'Data Intern');
    dsaTopic = (await prisma.topic.findFirstOrThrow({ where: { category: 'DSA' } })).id;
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

  async function makeApplication(company: string, title: string): Promise<string> {
    const c = (await send('post', '/companies', a, { name: company }).expect(201)).body.id;
    const o = (
      await send('post', '/opportunities', a, { companyId: c, title, type: 'INTERNSHIP' }).expect(
        201,
      )
    ).body.id;
    return (
      await send('post', '/applications', a, { opportunityId: o, channel: 'OFF_CAMPUS' }).expect(
        201,
      )
    ).body.id;
  }

  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const round = (over: Record<string, unknown> = {}) => ({
    applicationId: appId,
    type: 'TECHNICAL_INTERVIEW',
    occurredAt: daysAgo(2),
    ...over,
  });
  const createRound = async (over: Record<string, unknown> = {}, cookie = a): Promise<Round> =>
    (await send('post', '/memory/rounds', cookie, round(over)).expect(201)).body;
  const weaknesses = async (cookie = a): Promise<Weakness[]> =>
    (await get('/memory', cookie).expect(200)).body.weaknesses;

  // ---- recording a round (FR-062) ---------------------------------------------------------

  describe('a round', () => {
    let first: Round;

    it('stores the questions, how it felt, the mistakes and the lessons', async () => {
      first = await createRound({
        durationMinutes: 45,
        confidence: 'MEDIUM',
        outcome: 'PENDING',
        platform: 'Google Meet',
        notes: 'Two interviewers.',
        mistakes: 'Rushed the architecture.',
        questions: [
          {
            text: 'Explain your project architecture',
            answerNotes: 'Went bottom-up',
            wasSolved: false,
            topicId: dsaTopic,
          },
          { text: 'Why Isolation Forest?' },
        ],
        lessons: [{ text: 'Go high-level, then components, then data flow.' }],
        weaknesses: [
          { label: 'System design explanation', severity: 'CRITICAL', topicId: dsaTopic },
        ],
      });
      expect(first).toMatchObject({
        title: 'Mem Co technical interview',
        typeLabel: 'Technical interview',
        confidence: 'MEDIUM',
        mistakes: 'Rushed the architecture.',
        application: { id: appId, title: 'Backend Intern' },
        company: { name: 'Mem Co' },
      });
      expect(first.questions.map((q) => q.text)).toEqual([
        'Explain your project architecture',
        'Why Isolation Forest?',
      ]);
      expect(first.questions[0]).toMatchObject({ wasSolved: false, topic: { id: dsaTopic } });
      expect(first.lessons).toHaveLength(1);
      expect(first.weaknesses).toEqual([
        expect.objectContaining({
          label: 'System design explanation',
          severity: 'CRITICAL',
          occurrences: 1,
          repeated: false,
        }),
      ]);
    });

    it('appears in the application’s history, and as the last thing that happened to it', async () => {
      const detail = (await get(`/applications/${appId}`, a).expect(200)).body;
      const entry = detail.events.find((e: { type: string }) => e.type === 'ASSESSMENT_RECORDED');
      expect(entry).toMatchObject({
        summary: 'Recorded mem co technical interview: 2 questions, 1 lesson',
      });
      expect(entry.metadata).toMatchObject({ assessmentId: first.id });
      const rounds = (await get(`/memory/for?applicationId=${appId}`, a).expect(200))
        .body as Round[];
      expect(rounds.map((r) => r.id)).toEqual([first.id]);
      expect(rounds[0]!.questions).toHaveLength(2);
    });

    it('is on the Placement Memory page with its own card of questions and lessons', async () => {
      const page = (await get('/memory', a).expect(200)).body;
      const card = page.rounds.find((r: Round) => r.id === first.id);
      expect(card.questions).toHaveLength(2);
      expect(card.lessons[0].text).toMatch(/high-level/);
      expect(page.stats.rounds).toBeGreaterThanOrEqual(1);
      expect(page.stats.questions).toBeGreaterThanOrEqual(2);
    });

    it('refuses what makes no sense', async () => {
      await send('post', '/memory/rounds', a, round({ type: 'COFFEE_CHAT' })).expect(400);
      await send('post', '/memory/rounds', a, round({ occurredAt: 'yesterday' })).expect(400);
      await send('post', '/memory/rounds', a, round({ questions: [{ text: '   ' }] })).expect(400);
      await send('post', '/memory/rounds', a, round({ confidence: 'SURE' })).expect(400);
      await send('post', '/memory/rounds', a, round({ durationMinutes: 0 })).expect(400);
      await send('post', '/memory/rounds', a, round({ weaknesses: [{ label: '' }] })).expect(400);
      await send(
        'post',
        '/memory/rounds',
        a,
        round({ questions: [{ text: 'x', topicId: 'x'.repeat(25) }] }),
      ).expect(400);
    });

    it('can be edited, and the weaknesses that name it follow', async () => {
      const edited = (
        await send('patch', `/memory/rounds/${first.id}`, a, {
          type: 'HR_INTERVIEW',
          confidence: 'HIGH',
          outcome: 'CLEARED',
          mistakes: null,
        }).expect(200)
      ).body as Round;
      expect(edited).toMatchObject({
        title: 'Mem Co hr interview',
        confidence: 'HIGH',
        outcome: 'CLEARED',
        mistakes: null,
      });
      const w = (await weaknesses()).find((x) => x.label === 'System design explanation')!;
      expect(w.evidence[0]!.round).toBe('Mem Co hr interview');
      await send('patch', `/memory/rounds/${first.id}`, a, { type: 'TECHNICAL_INTERVIEW' }).expect(
        200,
      );
    });
  });

  // ---- questions and lessons ---------------------------------------------------------------

  describe('questions and lessons', () => {
    it('can be added, edited and removed on a round', async () => {
      const r = await createRound();
      let now = (
        await send('post', `/memory/rounds/${r.id}/questions`, a, {
          text: 'Difference between GRU and LSTM',
          wasSolved: true,
        }).expect(201)
      ).body as Round;
      const q = now.questions[0]!;
      expect(q).toMatchObject({ text: 'Difference between GRU and LSTM', wasSolved: true });
      now = (
        await send('patch', `/memory/questions/${q.id}`, a, {
          text: 'GRU versus LSTM',
          wasSolved: null,
          topicId: dsaTopic,
        }).expect(200)
      ).body;
      expect(now.questions[0]).toMatchObject({
        text: 'GRU versus LSTM',
        wasSolved: null,
        topic: { id: dsaTopic },
      });
      now = (await send('delete', `/memory/questions/${q.id}`, a).expect(200)).body;
      expect(now.questions).toEqual([]);

      now = (
        await send('post', `/memory/rounds/${r.id}/lessons`, a, {
          text: 'Ask for a hint sooner.',
        }).expect(201)
      ).body;
      const l = now.lessons[0]!;
      now = (
        await send('patch', `/memory/lessons/${l.id}`, a, {
          text: 'Ask for a hint after five minutes.',
        }).expect(200)
      ).body;
      expect(now.lessons[0]!.text).toBe('Ask for a hint after five minutes.');
      now = (await send('delete', `/memory/lessons/${l.id}`, a).expect(200)).body;
      expect(now.lessons).toEqual([]);
      await send('post', `/memory/rounds/${r.id}/lessons`, a, { text: ' ' }).expect(400);
      await send('post', `/memory/rounds/${r.id}/questions`, a, {
        text: 'x',
        topicId: 'x'.repeat(25),
      }).expect(400);
    });
  });

  // ---- repeated weaknesses (FR-063) -----------------------------------------------------------

  describe('weaknesses', () => {
    it('counts the same weakness across rounds, whatever the case, punctuation or word order', async () => {
      const r1 = await createRound({
        weaknesses: [{ label: 'Graph traversal', severity: 'MINOR' }],
      });
      const r2 = await createRound({
        applicationId: secondAppId,
        occurredAt: daysAgo(1),
        weaknesses: [{ label: 'traversal of GRAPHS!', severity: 'MODERATE' }],
      });
      const all = (await weaknesses()).filter((w) => /graph/i.test(w.label));
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({
        label: 'Graph traversal',
        occurrences: 2,
        repeated: true,
        severity: 'MODERATE',
      });
      expect(all[0]!.evidence.map((e) => e.assessmentId).sort()).toEqual([r1.id, r2.id].sort());
      expect(all[0]!.resolvedAt).toBeNull();
    });

    it('does not merge a different weakness, and a round counts once however often it is recorded', async () => {
      const r = await createRound({ weaknesses: [{ label: 'Graph theory basics' }] });
      await send('post', '/memory/weaknesses', a, {
        label: 'Graph theory basics',
        assessmentId: r.id,
      }).expect(201);
      await send('post', '/memory/weaknesses', a, {
        label: 'graph THEORY basics',
        assessmentId: r.id,
      }).expect(201);
      const w = (await weaknesses()).filter((x) => /theory/i.test(x.label));
      expect(w).toHaveLength(1);
      expect(w[0]).toMatchObject({ occurrences: 1, repeated: false });
      expect((await weaknesses()).filter((x) => /graph/i.test(x.label))).toHaveLength(2);
    });

    it('can be written down directly, and counts as one more time it came up', async () => {
      const made = (
        await send('post', '/memory/weaknesses', a, {
          label: 'Nervous at the start',
          severity: 'MINOR',
        }).expect(201)
      ).body as Weakness;
      expect(made).toMatchObject({
        occurrences: 1,
        evidence: [{ assessmentId: null, round: 'Written down directly' }],
      });
      const again = (
        await send('post', '/memory/weaknesses', a, {
          label: 'nervous at the start',
          severity: 'CRITICAL',
        }).expect(201)
      ).body as Weakness;
      expect(again).toMatchObject({
        id: made.id,
        occurrences: 2,
        repeated: true,
        severity: 'CRITICAL',
      });
    });

    it('is ranked: repeated first, then the most serious, with resolved ones last', async () => {
      const list = await weaknesses();
      const counts = list.map((w) => w.occurrences);
      const open = list.filter((w) => !w.resolvedAt);
      expect([...counts].slice(0, open.length)).toEqual([...open.map((w) => w.occurrences)]);
      expect(open.map((w) => w.occurrences)).toEqual(
        [...open.map((w) => w.occurrences)].sort((x, y) => y - x),
      );
      const target = open.at(-1)!;
      await send('patch', `/memory/weaknesses/${target.id}`, a, { resolved: true }).expect(200);
      const after = await weaknesses();
      expect(after.at(-1)!.id).toBe(target.id);
      expect(after.at(-1)!.resolvedAt).toBeTruthy();
    });

    it('is reopened when it comes up again', async () => {
      const w = (
        await send('post', '/memory/weaknesses', a, { label: 'Time management in OA' }).expect(201)
      ).body as Weakness;
      await send('patch', `/memory/weaknesses/${w.id}`, a, { resolved: true }).expect(200);
      const r = await createRound({
        type: 'ONLINE_ASSESSMENT',
        weaknesses: [{ label: 'time management in OA' }],
      });
      const now = (await weaknesses()).find((x) => x.id === w.id)!;
      expect(now).toMatchObject({ resolvedAt: null, occurrences: 2 });
      expect(r.weaknesses[0]).toMatchObject({ id: w.id, occurrences: 2 });
    });

    it('can be renamed, but not into another weakness’s words', async () => {
      const x = (
        await send('post', '/memory/weaknesses', a, { label: 'Pointer arithmetic' }).expect(201)
      ).body as Weakness;
      const y = (
        await send('post', '/memory/weaknesses', a, { label: 'Recursion base cases' }).expect(201)
      ).body as Weakness;
      await send('patch', `/memory/weaknesses/${y.id}`, a, { label: 'pointer ARITHMETIC' }).expect(
        409,
      );
      const renamed = await send('patch', `/memory/weaknesses/${y.id}`, a, {
        label: 'Recursion depth',
        severity: 'MINOR',
      }).expect(200);
      expect(renamed.body).toMatchObject({ label: 'Recursion depth', severity: 'MINOR' });
      await send('patch', `/memory/weaknesses/${x.id}`, a, { label: ' ' }).expect(400);
    });

    it('can be taken off one round while it stays on the others, and deleted outright', async () => {
      const r1 = await createRound({ weaknesses: [{ label: 'Explaining trade-offs' }] });
      const r2 = await createRound({ weaknesses: [{ label: 'Explaining trade-offs' }] });
      const w = r1.weaknesses[0]!;
      const left = (
        await send('delete', `/memory/rounds/${r1.id}/weaknesses/${w.id}`, a).expect(200)
      ).body as Round;
      expect(left.weaknesses).toEqual([]);
      const kept = (await weaknesses()).find((x) => x.id === w.id)!;
      expect(kept.occurrences).toBe(1);
      expect(kept.evidence.map((e) => e.assessmentId)).toEqual([r2.id]);
      await send('delete', `/memory/rounds/${r2.id}/weaknesses/${w.id}`, a).expect(200);
      expect((await weaknesses()).some((x) => x.id === w.id)).toBe(false);

      const lone = (await send('post', '/memory/weaknesses', a, { label: 'A one-off' }).expect(201))
        .body as Weakness;
      await send('delete', `/memory/weaknesses/${lone.id}`, a).expect(204);
      expect((await weaknesses()).some((x) => x.id === lone.id)).toBe(false);
    });
  });

  // ---- rounds waiting to be recorded (UI 27) ------------------------------------------------------

  describe('rounds to record', () => {
    const event = (over: Record<string, unknown>) =>
      prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Interview',
          category: 'INTERVIEW',
          startsAt: new Date(Date.now() - 3 * 3_600_000),
          applicationId: appId,
          ...over,
        } as never,
      });
    const due = async () =>
      (await get('/memory', a).expect(200)).body.due as {
        eventId: string;
        type: string;
        title: string;
      }[];

    it('offers an interview that has passed with no record, with its kind and company', async () => {
      const e = await event({ title: 'HR round with Priya' });
      const found = (await due()).find((d) => d.eventId === e.id);
      expect(found).toMatchObject({ type: 'HR_INTERVIEW', title: 'Mem Co hr interview' });
    });

    it('works out the kind from the event', async () => {
      const oa = await event({ category: 'ONLINE_ASSESSMENT', title: 'HackerRank test' });
      const gd = await event({ title: 'Group discussion' });
      const list = await due();
      expect(list.find((d) => d.eventId === oa.id)?.type).toBe('ONLINE_ASSESSMENT');
      expect(list.find((d) => d.eventId === gd.id)?.type).toBe('GROUP_DISCUSSION');
    });

    it('stops offering it once recorded, and a record cannot be made twice for one event', async () => {
      const e = await event({});
      expect((await due()).some((d) => d.eventId === e.id)).toBe(true);
      await createRound({ calendarEventId: e.id });
      expect((await due()).some((d) => d.eventId === e.id)).toBe(false);
      const clash = await send(
        'post',
        '/memory/rounds',
        a,
        round({ calendarEventId: e.id }),
      ).expect(409);
      expect(clash.body.message).toMatch(/already has a record/);
    });

    it('stops offering it once marked as not taken, and says so in the history', async () => {
      const e = await event({});
      await createRound({ calendarEventId: e.id, outcome: 'SKIPPED' });
      expect((await due()).some((d) => d.eventId === e.id)).toBe(false);
      const detail = (await get(`/applications/${appId}`, a).expect(200)).body;
      expect(detail.events.some((x: { summary: string }) => /not taken/.test(x.summary))).toBe(
        true,
      );
    });

    it('leaves out what has not happened, is old, is not an interview, or has no application', async () => {
      const future = await event({ startsAt: new Date(Date.now() + 3_600_000) });
      const old = await event({ startsAt: new Date(Date.now() - 20 * 86_400_000) });
      const task = await event({ category: 'TASK' });
      const loose = await event({ applicationId: null });
      const ids = (await due()).map((d) => d.eventId);
      for (const e of [future, old, task, loose]) expect(ids).not.toContain(e.id);
    });
  });

  // ---- deleting ---------------------------------------------------------------------------------------

  describe('deleting a round', () => {
    it('removes its questions and lessons but keeps the weakness, no longer counted, and the history gains a line', async () => {
      const r1 = await createRound({
        questions: [{ text: 'A question to lose' }],
        lessons: [{ text: 'A lesson to lose' }],
        weaknesses: [{ label: 'Keeping a pattern' }],
      });
      const r2 = await createRound({ weaknesses: [{ label: 'keeping a PATTERN' }] });
      expect((await weaknesses()).find((w) => w.label === 'Keeping a pattern')!.occurrences).toBe(
        2,
      );

      await send('delete', `/memory/rounds/${r1.id}`, a).expect(204);
      await get(`/memory/rounds/${r1.id}`, a).expect(404);
      expect(await prisma.question.count({ where: { assessmentId: r1.id } })).toBe(0);
      expect(
        await prisma.question.count({ where: { userId: aliceId, text: 'A question to lose' } }),
      ).toBe(0);
      expect(
        await prisma.lesson.count({ where: { userId: aliceId, text: 'A lesson to lose' } }),
      ).toBe(0);

      const w = (await weaknesses()).find((x) => x.label === 'Keeping a pattern')!;
      expect(w.occurrences).toBe(1);
      expect(w.evidence.find((e) => e.roundDeleted)).toMatchObject({
        round: 'Mem Co technical interview',
      });
      expect(w.evidence.find((e) => e.assessmentId === r2.id)).toBeTruthy();

      const detail = (await get(`/applications/${appId}`, a).expect(200)).body;
      expect(
        detail.events.some((e: { summary: string }) => /^Removed the record of/.test(e.summary)),
      ).toBe(true);
      // The earlier line is still there: history is never rewritten.
      expect(
        detail.events.filter(
          (e: { metadata: { assessmentId?: string } }) => e.metadata?.assessmentId === r1.id,
        ),
      ).toHaveLength(2);
      const audit = await prisma.auditEvent.findFirst({
        where: { userId: aliceId, entityType: 'AssessmentRecord', entityId: r1.id },
      });
      expect(audit?.action).toBe('RESOURCE_DELETED');
    });

    it('leaves a weakness with no round behind it at no occurrences, still listed', async () => {
      const r = await createRound({ weaknesses: [{ label: 'Only ever in one round' }] });
      await send('delete', `/memory/rounds/${r.id}`, a).expect(204);
      const w = (await weaknesses()).find((x) => x.label === 'Only ever in one round')!;
      expect(w).toMatchObject({ occurrences: 0, repeated: false });
    });
  });

  // ---- ownership (NFR-007) ------------------------------------------------------------------------------

  describe('ownership', () => {
    it('another student cannot see, change or add to a round, and cannot record one on another’s application', async () => {
      const r = await createRound({
        questions: [{ text: 'Private question' }],
        lessons: [{ text: 'Private lesson' }],
        weaknesses: [{ label: 'Private weakness' }],
      });
      const q = r.questions[0]!;
      const l = r.lessons[0]!;
      const w = r.weaknesses[0]!;
      await get(`/memory/rounds/${r.id}`, m).expect(404);
      await send('patch', `/memory/rounds/${r.id}`, m, { confidence: 'LOW' }).expect(404);
      await send('delete', `/memory/rounds/${r.id}`, m).expect(404);
      await send('post', `/memory/rounds/${r.id}/questions`, m, { text: 'x' }).expect(404);
      await send('post', `/memory/rounds/${r.id}/lessons`, m, { text: 'x' }).expect(404);
      await send('patch', `/memory/questions/${q.id}`, m, { text: 'x' }).expect(404);
      await send('delete', `/memory/questions/${q.id}`, m).expect(404);
      await send('patch', `/memory/lessons/${l.id}`, m, { text: 'x' }).expect(404);
      await send('delete', `/memory/lessons/${l.id}`, m).expect(404);
      await send('patch', `/memory/weaknesses/${w.id}`, m, { resolved: true }).expect(404);
      await send('delete', `/memory/weaknesses/${w.id}`, m).expect(404);
      await send('delete', `/memory/rounds/${r.id}/weaknesses/${w.id}`, m).expect(404);
      await send('post', '/memory/weaknesses', m, { label: 'x', assessmentId: r.id }).expect(404);
      await send('post', '/memory/rounds', m, round()).expect(404);
      await get(`/memory/for?applicationId=${appId}`, m).expect(404);

      const page = (await get('/memory', m).expect(200)).body;
      expect(page).toMatchObject({
        rounds: [],
        weaknesses: [],
        due: [],
        stats: { rounds: 0, questions: 0, repeated: 0 },
      });
      // And a weakness of the same words in another account is its own, not Alice's.
      const mine = (
        await send('post', '/memory/weaknesses', m, { label: 'Private weakness' }).expect(201)
      ).body as Weakness;
      expect(mine.id).not.toBe(w.id);
      expect(mine.occurrences).toBe(1);
      expect((await weaknesses()).find((x) => x.id === w.id)!.occurrences).toBe(1);
    });

    it('cannot be tied to another student’s calendar event', async () => {
      const theirs = await prisma.calendarEvent.create({
        data: {
          userId: aliceId,
          title: 'Theirs',
          category: 'INTERVIEW',
          startsAt: new Date(Date.now() - 3_600_000),
          applicationId: appId,
        },
      });
      const malloryApp = await (async () => {
        const c = (await send('post', '/companies', m, { name: 'M Co' }).expect(201)).body.id;
        const o = (
          await send('post', '/opportunities', m, {
            companyId: c,
            title: 'X',
            type: 'INTERNSHIP',
          }).expect(201)
        ).body.id;
        return (
          await send('post', '/applications', m, {
            opportunityId: o,
            channel: 'OFF_CAMPUS',
          }).expect(201)
        ).body.id as string;
      })();
      await send('post', '/memory/rounds', m, {
        applicationId: malloryApp,
        type: 'ONLINE_ASSESSMENT',
        occurredAt: daysAgo(1),
        calendarEventId: theirs.id,
      }).expect(404);
    });
  });
});
