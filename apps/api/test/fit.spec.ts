import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { PromptedLlm, type LlmTransport } from '@coldprep/ai';
import { FitError, FitRunner } from '@coldprep/ingestion';
import { AppModule } from '../src/app.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 3.2 exit condition (SRS 12.3): fit analysis shows matching evidence and gaps.
 * Also FR-023 (explainable, from profile evidence and requirements), SRS 3.5 (kept
 * over time), SRS 11 (a model may help but cannot change the score or invent), and
 * ownership (NFR-007).
 *
 * The model is scripted so the suite is deterministic; the rules, the checks on
 * what the model says, the database and the endpoints are real.
 */

interface QueuedJob {
  queue: string;
  name: string;
  userId: string;
  data: Record<string, unknown>;
}

class ScriptedTransport implements LlmTransport {
  readonly provider = 'scripted';
  matching: () => unknown = () => ({ matches: [] });
  summary: () => unknown = () => ({ summary: 'You cover most of what it asks for.' });
  calls: { kind: 'matching' | 'summary'; user: string }[] = [];
  send(input: { system: string; user: string }) {
    const kind = input.system.includes('profile is listed as approved facts')
      ? 'matching'
      : 'summary';
    this.calls.push({ kind, user: input.user });
    return Promise.resolve({
      text: JSON.stringify(kind === 'matching' ? this.matching() : this.summary()),
      inputTokens: 5,
      outputTokens: 5,
    });
  }
}

describe('fit assessment (step 3.2)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `fit-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `fit-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';
  let malloryId = '';
  let companyId = '';
  let oppId = '';
  let projectId = '';
  const queued: QueuedJob[] = [];
  const transport = new ScriptedTransport();
  const llm = new PromptedLlm(transport, 'scripted-model');
  const progress: string[] = [];

  // Small wrapper so each test reads clearly.
  class CompanyFit {
    private readonly r: FitRunner;
    constructor(withLlm: boolean) {
      this.r = new FitRunner({
        db: prisma,
        llm: withLlm ? llm : null,
        modelName: 'scripted-model',
      });
    }
    go(userId: string, opportunityId: string, useAi = true) {
      return this.r.run(
        { opportunityId, useAi },
        {
          userId,
          progress: (_p, message) => {
            progress.push(message);
            return Promise.resolve();
          },
        },
      );
    }
  }

  const runner = (withLlm = true) => new CompanyFit(withLlm);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
    malloryId = (await prisma.user.findUniqueOrThrow({ where: { email: mallory.email } })).id;

    for (const s of [
      { slug: 'python', name: 'Python', aliases: ['py'] },
      { slug: 'sql', name: 'SQL', aliases: [] },
      { slug: 'kubernetes', name: 'Kubernetes', aliases: ['k8s'] },
    ]) {
      await prisma.skill.upsert({
        where: { slug: s.slug },
        update: {},
        create: { ...s, category: 'TOOL' },
      });
    }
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

  async function addRequirements(opportunityId: string, rows: object[]) {
    await prisma.requirement.deleteMany({ where: { opportunityId } });
    const python = await prisma.skill.findUniqueOrThrow({ where: { slug: 'python' } });
    await prisma.requirement.createMany({
      data: rows.map((r, order) => ({
        opportunityId,
        sortOrder: order,
        confidence: 'HIGH' as const,
        ...(r as object),
        ...((r as { label?: string }).label === 'Python' ? { skillId: python.id } : {}),
      })) as never,
    });
  }

  const REQUIREMENTS = [
    { label: 'Python', rawText: 'Strong Python skills', kind: 'SKILL', isMandatory: true },
    { label: 'SQL', rawText: 'Working knowledge of SQL', kind: 'SKILL', isMandatory: true },
    { label: 'FastAPI', rawText: 'Familiarity with FastAPI', kind: 'SKILL', isMandatory: false },
    {
      label: 'Kubernetes',
      rawText: 'Experience with Kubernetes',
      kind: 'SKILL',
      isMandatory: true,
    },
    {
      label: 'Distributed systems',
      rawText: 'Understanding of distributed systems',
      kind: 'SKILL',
      isMandatory: false,
    },
    {
      label: 'Final-year B.Tech',
      rawText: 'Currently in the final year of a B.Tech',
      kind: 'ELIGIBILITY',
      isMandatory: true,
    },
    {
      label: 'Build APIs',
      rawText: 'You will build APIs',
      kind: 'RESPONSIBILITY',
      isMandatory: false,
    },
  ];

  describe('before there is anything to compare', () => {
    it('says so, and will not queue nothing-to-compare as a score', async () => {
      const company = (
        await send('post', '/companies', a, {
          name: `Fit Co ${run}`,
          domain: `fit-${run}.example`,
        }).expect(201)
      ).body;
      companyId = company.id;
      oppId = (
        await send('post', '/opportunities', a, {
          companyId,
          title: 'Backend Intern',
          type: 'INTERNSHIP',
          location: 'Bengaluru',
        }).expect(201)
      ).body.id;
      await addRequirements(oppId, REQUIREMENTS);

      const res = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body;
      expect(res).toMatchObject({
        latest: null,
        stale: false,
        profileReady: false,
        requirementCount: 7,
      });
      await expect(runner().go(aliceId, oppId)).rejects.toMatchObject({
        userMessage: expect.stringMatching(/nothing in your profile to compare/),
      });
      await expect(runner().go(aliceId, oppId)).rejects.toBeInstanceOf(FitError);
    });
  });

  describe('working one out', () => {
    beforeAll(async () => {
      await send('patch', '/me/profile', a, {
        degree: 'B.Tech',
        branch: 'CSE',
        graduationYear: new Date().getFullYear() + 1,
        cgpa: 8.4,
        preferredLocations: ['Bengaluru'],
      }).expect(200);
      projectId = (
        await send('post', '/me/projects', a, {
          name: 'Ticket router',
          description: 'Routes helpdesk tickets using a small classifier and a REST API.',
          stack: ['Python', 'PostgreSQL', 'FastAPI'],
        }).expect(201)
      ).body.id;
      await send('post', '/me/skills', a, {
        skillName: 'Python',
        proficiency: 'ADVANCED',
        projectIds: [projectId],
      }).expect(201);
      await send('post', '/me/skills', a, { skillName: 'SQL', proficiency: 'PROFICIENT' }).expect(
        201,
      );
    });

    it('queues a job and returns its id (SRS 6.6)', async () => {
      queued.length = 0;
      const res = await send('post', `/opportunities/${oppId}/fit-assessment`, a, {}).expect(202);
      expect(res.body.jobId).toBeTruthy();
      expect(queued[0]).toMatchObject({
        queue: 'ai',
        userId: aliceId,
        data: { kind: 'FIT_ASSESSMENT', opportunityId: oppId, useAi: true },
      });
    });

    it('scores from the rules, shows the evidence behind each match and each gap (FR-023)', async () => {
      // The scripted answer needs the real requirement id.
      const dist = await prisma.requirement.findFirstOrThrow({
        where: { opportunityId: oppId, label: 'Distributed systems' },
      });
      const kube = await prisma.requirement.findFirstOrThrow({
        where: { opportunityId: oppId, label: 'Kubernetes' },
      });
      transport.matching = () => ({
        matches: [
          {
            requirementId: dist.id,
            itemKey: `project:${projectId}`,
            strength: 'PARTIAL',
            quote: 'REST API',
          },
          // Invented: no such profile item.
          {
            requirementId: kube.id,
            itemKey: 'skill:does-not-exist',
            strength: 'GOOD',
            quote: 'Kubernetes',
          },
          // Invented: the item exists but does not say this.
          {
            requirementId: kube.id,
            itemKey: `project:${projectId}`,
            strength: 'GOOD',
            quote: 'ran a Kubernetes cluster',
          },
        ],
      });
      transport.summary = () => ({
        summary: 'You cover the core skills; Kubernetes is the main gap.',
      });

      const outcome = await runner().go(aliceId, oppId);
      expect(outcome.reused).toBe(false);
      expect(outcome.summaryIsAi).toBe(true);
      expect(outcome.score).not.toBeNull();

      const body = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body;
      const latest = body.latest;
      expect(latest).toMatchObject({
        score: outcome.score,
        band: outcome.band,
        summary: 'You cover the core skills; Kubernetes is the main gap.',
        summaryIsAi: true,
        modelVersion: 'fit-engine@1+scripted-model',
        promptVersion: 'fit-summary@1',
      });
      expect(latest.scoredCount).toBe(6);

      const covered = Object.fromEntries(
        latest.evidence.map((e: { requirement: string }) => [e.requirement, e]),
      );
      expect(Object.keys(covered).sort()).toEqual([
        'Distributed systems',
        'FastAPI',
        'Final-year B.Tech',
        'Python',
        'SQL',
      ]);
      expect(covered.Python).toMatchObject({
        strength: 'STRONG',
        evidenceType: 'PROJECT',
        evidenceName: 'Ticket router',
        evidenceId: projectId,
      });
      expect(covered.SQL).toMatchObject({ unsupported: true });
      expect(covered.FastAPI).toMatchObject({ evidenceType: 'PROJECT', strength: 'GOOD' });
      expect(covered['Final-year B.Tech']).toMatchObject({
        evidenceType: 'EDUCATION',
        strength: 'STRONG',
      });
      // Found by the model, and marked so, with the quote that was checked.
      expect(covered['Distributed systems']).toMatchObject({ viaAi: true, quote: 'REST API' });

      const gaps = latest.gaps as {
        requirement: string;
        severity: string;
        reason: string;
        suggestion: string;
      }[];
      expect(gaps[0]).toMatchObject({ requirement: 'Kubernetes', severity: 'HIGH' });
      expect(gaps[0]?.suggestion).toContain('If you have used Kubernetes');
      expect(gaps.some((g) => g.requirement === 'SQL' && g.severity === 'MEDIUM')).toBe(true);
      expect(gaps.every((g) => g.reason.length > 0 && g.suggestion.length > 0)).toBe(true);
      // Responsibilities describe the work; they are not tested.
      expect(JSON.stringify(latest)).not.toContain('Build APIs');
      // In the preferred city, so it is a note and not a deduction.
      expect(latest.notes.map((n: { text: string }) => n.text).join(' ')).toContain(
        'one of your preferred places',
      );
      expect(body).toMatchObject({ stale: false, profileReady: true });
      expect(body.history).toHaveLength(1);
    });

    it('records each model call for audit, and the page text reaches the model fenced', async () => {
      const jobs = await prisma.aIJob.findMany({
        where: { userId: aliceId, kind: 'FIT_ASSESSMENT' },
        orderBy: { createdAt: 'asc' },
      });
      expect(jobs.map((j) => [j.promptVersion, j.status])).toEqual([
        ['fit-matching@1', 'SUCCEEDED'],
        ['fit-summary@1', 'SUCCEEDED'],
      ]);
      const matching = transport.calls.find((c) => c.kind === 'matching');
      expect(matching?.user).toContain('<approved_facts>');
      expect(matching?.user).toContain(`[project:${projectId}]`);
      // The role's own words are data.
      expect(matching?.user).toMatch(
        /<untrusted_document label="requirements the role asks for">[\s\S]*Understanding of distributed systems/,
      );
    });

    it('asked again with nothing changed, it keeps the earlier check and does not call the model', async () => {
      const calls = transport.calls.length;
      const outcome = await runner().go(aliceId, oppId);
      expect(outcome.reused).toBe(true);
      expect(outcome.message).toMatch(/still stands/);
      expect(transport.calls.length).toBe(calls);
      expect(
        await prisma.fitAssessment.count({ where: { userId: aliceId, opportunityId: oppId } }),
      ).toBe(1);
    });

    it('a fresh read of the same posting does not make it look changed', async () => {
      await addRequirements(oppId, REQUIREMENTS); // new row ids, same words
      const body = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body;
      expect(body.stale).toBe(false);
    });

    it('when the profile changes it says the check is out of date, and a new one is kept beside the old', async () => {
      const before = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body.latest
        .score as number;
      await send('post', '/me/skills', a, {
        skillName: 'Kubernetes',
        proficiency: 'PROFICIENT',
        projectIds: [projectId],
      }).expect(201);
      expect((await get(`/opportunities/${oppId}/fit`, a).expect(200)).body.stale).toBe(true);

      transport.matching = () => ({ matches: [] });
      const outcome = await runner().go(aliceId, oppId);
      expect(outcome.reused).toBe(false);
      expect(outcome.score as number).toBeGreaterThan(before);

      const body = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body;
      expect(body.stale).toBe(false);
      expect(body.history.map((h: { score: number }) => h.score)).toEqual([outcome.score, before]);
      expect(body.latest.evidence.map((e: { requirement: string }) => e.requirement)).toContain(
        'Kubernetes',
      );
      expect(
        body.latest.gaps.find((g: { requirement: string }) => g.requirement === 'Kubernetes'),
      ).toBeUndefined();
    });

    it('a summary that adds a figure is not used, and the plain sentence stands (SRS 11)', async () => {
      await send('post', '/me/skills', a, { skillName: 'React', proficiency: 'FAMILIAR' }).expect(
        201,
      );
      transport.summary = () => ({
        summary: 'You are a 97% match and will certainly get an interview.',
      });
      const outcome = await runner().go(aliceId, oppId);
      expect(outcome.summaryIsAi).toBe(false);
      const latest = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body.latest;
      expect(latest.summaryIsAi).toBe(false);
      expect(latest.summary).not.toContain('97');
      expect(latest.summary).toMatch(/of the \d+ requirements that can be checked/);
      expect(latest.modelVersion).toBe('fit-engine@1');
    });

    it('a model that fails leaves the rules’ answer, and says nothing false', async () => {
      await send('post', '/me/skills', a, { skillName: 'Git', proficiency: 'FAMILIAR' }).expect(
        201,
      );
      const broken = new PromptedLlm(
        { provider: 'broken', send: () => Promise.reject(new Error('down')) },
        'm',
      );
      const outcome = await new FitRunner({ db: prisma, llm: broken, modelName: 'm' }).run(
        { opportunityId: oppId, useAi: true },
        { userId: aliceId },
      );
      expect(outcome.score).not.toBeNull();
      expect(outcome.summaryIsAi).toBe(false);
    });
  });

  describe('without a model', () => {
    it('still works out the fit from the rules, with a plain sentence', async () => {
      const opp2 = (
        await send('post', '/opportunities', a, {
          companyId,
          title: 'Data Intern',
          type: 'INTERNSHIP',
        }).expect(201)
      ).body.id;
      await addRequirements(opp2, REQUIREMENTS.slice(0, 4));
      const outcome = await runner(false).go(aliceId, opp2);
      expect(outcome.summaryIsAi).toBe(false);
      const latest = (await get(`/opportunities/${opp2}/fit`, a).expect(200)).body.latest;
      expect(latest).toMatchObject({
        summaryIsAi: false,
        promptVersion: null,
        modelVersion: 'fit-engine@1',
      });
      expect(latest.summary).toContain('requirements that can be checked');
    });

    it('does not pretend to a number when the role lists too little to judge', async () => {
      const opp3 = (
        await send('post', '/opportunities', a, {
          companyId,
          title: 'Thin Role',
          type: 'INTERNSHIP',
        }).expect(201)
      ).body.id;
      await addRequirements(opp3, REQUIREMENTS.slice(0, 2));
      await runner(false).go(aliceId, opp3);
      const latest = (await get(`/opportunities/${opp3}/fit`, a).expect(200)).body.latest;
      expect(latest).toMatchObject({ score: null, band: null });
      expect(latest.summary).toContain('too few requirements');
    });
  });

  describe('where it shows', () => {
    it('the latest fit comes with the applications, for the pipeline cards (UI 18)', async () => {
      await send('post', '/applications', a, {
        opportunityId: oppId,
        channel: 'OFF_CAMPUS',
      }).expect(201);
      const list = (await get('/applications', a).expect(200)).body as {
        opportunity: {
          id: string;
          fitAssessments: { score: number | null; band: string | null }[];
        };
      }[];
      const row = list.find((r) => r.opportunity.id === oppId);
      const latest = (await get(`/opportunities/${oppId}/fit`, a).expect(200)).body.latest;
      expect(row?.opportunity.fitAssessments).toHaveLength(1);
      expect(row?.opportunity.fitAssessments[0]).toMatchObject({
        score: latest.score,
        band: latest.band,
      });
    });
  });

  describe('ownership (NFR-007)', () => {
    it('another student cannot read, queue or run a fit on this role', async () => {
      await get(`/opportunities/${oppId}/fit`, m).expect(404);
      await send('post', `/opportunities/${oppId}/fit-assessment`, m, {}).expect(404);
      await expect(runner().go(malloryId, oppId)).rejects.toMatchObject({
        userMessage: expect.stringMatching(/not here/),
      });
    });

    it('is worked out from the student’s own profile, not anyone else’s', async () => {
      const company = (
        await send('post', '/companies', m, {
          name: `Her Co ${run}`,
          domain: `her-${run}.example`,
        }).expect(201)
      ).body;
      const opp = (
        await send('post', '/opportunities', m, {
          companyId: company.id,
          title: 'Backend Intern',
          type: 'INTERNSHIP',
        }).expect(201)
      ).body.id;
      await addRequirements(opp, REQUIREMENTS);
      const body = (await get(`/opportunities/${opp}/fit`, m).expect(200)).body;
      expect(body).toMatchObject({ latest: null, profileReady: false });
      await expect(runner().go(malloryId, opp)).rejects.toBeInstanceOf(FitError);
    });
  });
});
