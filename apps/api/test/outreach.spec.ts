import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { PromptedLlm, type LlmTransport } from '@coldprep/ai';
import { DraftError, DraftRunner } from '@coldprep/ingestion';
import { blocking, buildDraftContext, checkDraft } from '@coldprep/shared';
import { loadDraftSource } from '@coldprep/db';
import { AppModule } from '../src/app.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 3.3 exit condition (SRS 12.3): the generated email contains no invented
 * student facts and is editable before sending. Also FR-024, FR-025, SRS 11,
 * NFR-016 (a draft is a suggestion), and ownership (NFR-007).
 *
 * The model is scripted, so the suite is deterministic. What is real is everything
 * that decides whether a draft is believed: the facts, the checks, the retry, the
 * fallback, the database, and the endpoints.
 */

interface QueuedJob {
  queue: string;
  name: string;
  userId: string;
  data: { kind: string; request: Record<string, unknown> };
}

const GOOD = `Hi Rahul,

I'm writing about the Backend Intern role at Fit Co. I was interested to see what Fit Co is building with payment APIs.

I'm Alice, a B.Tech CSE student. One thing I built is Ticket router: Cut triage time from 3 hours to 25 minutes. I am comfortable with Python.

Could we have a short conversation, or could you point me to the right person? Thank you for your time.

Best,
Alice`;

class ScriptedTransport implements LlmTransport {
  readonly provider = 'scripted';
  /** Each call takes the next answer; the last repeats. */
  answers: unknown[] = [];
  calls: string[] = [];
  fail = false;
  send(input: { user: string }) {
    this.calls.push(input.user);
    if (this.fail) return Promise.reject(new Error('down'));
    const answer = this.answers[Math.min(this.calls.length - 1, this.answers.length - 1)];
    return Promise.resolve({ text: JSON.stringify(answer), inputTokens: 5, outputTokens: 5 });
  }
  script(...answers: unknown[]) {
    this.answers = answers;
    this.calls = [];
    this.fail = false;
  }
}

const draftOf = (
  body: string,
  subject = 'Backend Intern at Fit Co',
  usedFacts = ['student.name'],
) => ({
  subject,
  body,
  usedFacts,
});

describe('outreach drafts (step 3.3)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `out-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `out-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';
  let companyId = '';
  let otherCompanyId = '';
  let oppId = '';
  let contactId = '';
  let otherContactId = '';
  const queued: QueuedJob[] = [];
  const transport = new ScriptedTransport();
  const llm = new PromptedLlm(transport, 'scripted-model');
  const runner = (withLlm = true) =>
    new DraftRunner({ db: prisma, llm: withLlm ? llm : null, modelName: 'scripted-model' });
  const write = (request: Record<string, unknown>, withLlm = true) =>
    runner(withLlm).run({ useAi: true, ...request } as never, { userId: aliceId });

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

    await send('patch', '/me/profile', a, {
      degree: 'B.Tech',
      branch: 'CSE',
      graduationYear: 2027,
      portfolioUrl: 'https://alice.example',
    }).expect(200);
    const project = (
      await send('post', '/me/projects', a, {
        name: 'Ticket router',
        description: 'Routes helpdesk tickets using a small classifier.',
        stack: ['Python', 'FastAPI'],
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
        name: 'Fit Co',
        domain: `fitco-${run}.example`,
      }).expect(201)
    ).body.id;
    otherCompanyId = (
      await send('post', '/companies', a, {
        name: 'Other Co',
        domain: `other-${run}.example`,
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
        role: 'Backend lead',
        email: 'rahul@fitco.example',
      }).expect(201)
    ).body.id;
    otherContactId = (
      await send('post', `/companies/${otherCompanyId}/contacts`, a, { name: 'Priya Nair' }).expect(
        201,
      )
    ).body.id;
    await prisma.companySnapshot.create({
      data: {
        userId: aliceId,
        companyId,
        summary: 'Fit Co builds payment tools.',
        isAiGenerated: true,
        data: {
          products: ['payment APIs'],
          technologies: ['Python', 'Go'],
          locations: ['Bengaluru'],
        },
      },
    });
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

  describe('requests', () => {
    it('queues a draft and returns a job id (SRS 6.6)', async () => {
      queued.length = 0;
      const res = await send('post', '/outreach/draft', a, {
        opportunityId: oppId,
        contactId,
      }).expect(202);
      expect(res.body.jobId).toBeTruthy();
      expect(queued[0]).toMatchObject({
        queue: 'ai',
        userId: aliceId,
        data: { kind: 'EMAIL_DRAFT', request: { opportunityId: oppId, contactId, useAi: true } },
      });
    });

    it('takes a note on what the draft should focus on, and refuses an overlong one', async () => {
      queued.length = 0;
      await send('post', '/outreach/draft', a, {
        opportunityId: oppId,
        guidance: 'Keep it short. I am free from June.',
      }).expect(202);
      expect(queued[0]).toMatchObject({
        data: { request: { guidance: 'Keep it short. I am free from June.' } },
      });
      await send('post', '/outreach/draft', a, {
        opportunityId: oppId,
        guidance: 'x'.repeat(601),
      }).expect(400);
    });

    it('needs to know who it is for', async () => {
      await send('post', '/outreach/draft', a, {}).expect(400);
    });

    it('will not use another student’s role, company or contact', async () => {
      await send('post', '/outreach/draft', m, { opportunityId: oppId }).expect(404);
      await send('post', '/outreach/draft', m, { companyId }).expect(404);
      await send('post', '/outreach/draft', a, { companyId, contactId: 'x'.repeat(25) }).expect(
        404,
      );
    });
  });

  describe('a model’s draft', () => {
    let outreachId = '';

    it('is stored for the student to edit, marked as AI, with the facts it drew on', async () => {
      transport.script(
        draftOf(GOOD, 'Backend Intern at Fit Co', ['student.name', 'contact.name', 'role.title']),
      );
      const out = await write({ opportunityId: oppId, contactId });
      expect(out).toMatchObject({ writtenBy: 'AI', notes: [] });
      outreachId = out.outreachId;

      const body = (await get(`/outreach/${outreachId}`, a).expect(200)).body;
      expect(body).toMatchObject({
        status: 'DRAFT',
        company: { name: 'Fit Co' },
        contact: { name: 'Rahul Sharma', email: 'rahul@fitco.example' },
        opportunity: { title: 'Backend Intern' },
        recipientHasEmail: true,
      });
      expect(body.draft).toMatchObject({
        version: 1,
        subject: 'Backend Intern at Fit Co',
        isAiGenerated: true,
        promptVersion: 'email-draft@2',
        editedByUserAt: null,
      });
      expect(body.draft.groundingRefs).toEqual(['student.name', 'contact.name', 'role.title']);
      expect(body.issues.filter((i: { severity: string }) => i.severity === 'FIX')).toEqual([]);
    });

    it('shows what it drew on, and how much (UI 20)', async () => {
      const { panel } = (await get(`/outreach/${outreachId}`, a).expect(200)).body;
      expect(panel.contactNamed).toBe(true);
      expect(panel.roleMentioned).toBe(true);
      expect(panel.company.find((c: { label: string }) => c.label === 'payment APIs').used).toBe(
        true,
      );
      expect(panel.company.find((c: { label: string }) => c.label === 'Go').used).toBe(false);
      expect(
        panel.experience.find((c: { label: string }) => c.label === 'Ticket router').used,
      ).toBe(true);
      expect(panel.strength).toBe(
        panel.parts.reduce((n: number, p: { points: number }) => n + p.points, 0),
      );
      expect(panel.strength).toBeGreaterThanOrEqual(80);
    });

    it('is never sent from here, and says why (FR-026)', async () => {
      const { send: s } = (await get(`/outreach/${outreachId}`, a).expect(200)).body;
      expect(s).toMatchObject({ available: false });
      expect(s.reason).toMatch(/email is not connected/);
    });

    it('every model call is recorded (SRS 6.4), and the company text reaches it as data', async () => {
      const job = await prisma.aIJob.findFirstOrThrow({
        where: { userId: aliceId, kind: 'EMAIL_DRAFT' },
        orderBy: { createdAt: 'desc' },
      });
      expect(job).toMatchObject({
        status: 'SUCCEEDED',
        promptVersion: 'email-draft@2',
        provider: 'scripted',
      });
      const shown = transport.calls[0] ?? '';
      expect(shown).toContain('<approved_facts>');
      expect(shown).toContain('[student.name] Alice');
      expect(shown).toMatch(
        /<untrusted_document label="what was read about the company and the role">[\s\S]*payment APIs/,
      );
      // What is only company or role text is not offered as an approved fact.
      expect(shown.split('</approved_facts>')[0]).not.toContain('company.product');
    });

    it('is checked live, so an edit is judged by what it says now', async () => {
      const edited = GOOD.replace('3 hours to 25 minutes', '3 hours to 5 minutes');
      await send('patch', `/outreach/${outreachId}/draft`, a, {
        subject: 'Backend Intern at Fit Co',
        body: edited,
      }).expect(200);
      const body = (await get(`/outreach/${outreachId}`, a).expect(200)).body;
      expect(body.draft).toMatchObject({ version: 2, isAiGenerated: false });
      expect(body.draft.editedByUserAt).toBeTruthy();
      const fix = body.issues.filter((i: { severity: string }) => i.severity === 'FIX');
      expect(fix.map((i: { code: string; found: string }) => `${i.code}:${i.found}`)).toEqual([
        'NUMBER:5',
      ]);
      expect(fix[0].message).toContain('not a figure in your profile');
    });
  });

  describe('editing (FR-025)', () => {
    let id = '';
    beforeAll(async () => {
      transport.script(draftOf(GOOD));
      id = (await write({ opportunityId: oppId, contactId })).outreachId;
    });

    it('keeps each edit as a new version beside the one it came from', async () => {
      await send('patch', `/outreach/${id}/draft`, a, {
        subject: 'Hello',
        body: 'Hi Rahul,\n\nShort and mine.\n\nBest,\nAlice',
      }).expect(200);
      const body = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(
        body.versions.map((v: { version: number; isAiGenerated: boolean }) => [
          v.version,
          v.isAiGenerated,
        ]),
      ).toEqual([
        [2, false],
        [1, true],
      ]);
      expect(body.subject).toBe('Hello');
    });

    it('saving what is already there makes no new version', async () => {
      await send('patch', `/outreach/${id}/draft`, a, {
        subject: 'Hello',
        body: 'Hi Rahul,\n\nShort and mine.\n\nBest,\nAlice',
      }).expect(200);
      expect((await get(`/outreach/${id}`, a).expect(200)).body.versions).toHaveLength(2);
    });

    it('can bring an earlier version back, as a new one, still marked as the AI’s', async () => {
      await send('post', `/outreach/${id}/draft/restore/1`, a).expect(200);
      const body = (await get(`/outreach/${id}`, a).expect(200)).body;
      expect(body.draft).toMatchObject({ version: 3, isAiGenerated: true, body: GOOD });
      await send('post', `/outreach/${id}/draft/restore/9`, a).expect(404);
    });

    it('changes who it is to, only within the company', async () => {
      const none = (
        await send('patch', `/outreach/${id}/recipient`, a, { contactId: null }).expect(200)
      ).body;
      expect(none.contact).toBeNull();
      expect(none.panel.contactNamed).toBeNull();
      await send('patch', `/outreach/${id}/recipient`, a, { contactId: otherContactId }).expect(
        400,
      );
      const back = (await send('patch', `/outreach/${id}/recipient`, a, { contactId }).expect(200))
        .body;
      expect(back.contact.name).toBe('Rahul Sharma');
    });

    it('can be discarded', async () => {
      await send('delete', `/outreach/${id}`, a).expect(204);
      await get(`/outreach/${id}`, a).expect(404);
    });

    it('lists the student’s drafts', async () => {
      const list = (await get('/outreach', a).expect(200)).body as {
        company: { name: string };
        draft: { version: number } | null;
      }[];
      expect(list.length).toBeGreaterThan(0);
      expect(list[0]).toMatchObject({ company: { name: 'Fit Co' } });
    });
  });

  describe('a model that goes beyond the profile (SRS 11)', () => {
    it('is told what was wrong and tries again; a corrected draft is used, and the student is told', async () => {
      const invented = GOOD.replace(
        'Cut triage time from 3 hours to 25 minutes',
        'Improved accuracy by 95%',
      );
      transport.script(draftOf(invented), draftOf(GOOD));
      const out = await write({ opportunityId: oppId, contactId });
      expect(out.writtenBy).toBe('AI');
      expect(out.notes.join(' ')).toMatch(/corrected and checked again/);
      expect(transport.calls).toHaveLength(2);
      expect(transport.calls[1]).toContain(
        'correction: Your last draft had a number or amount that is not in the facts',
      );
      const stored = await prisma.emailDraft.findFirstOrThrow({
        where: { outreachId: out.outreachId },
      });
      expect(stored.body).toBe(GOOD);
      expect(stored.body).not.toContain('95');
    });

    it('is not used at all if it will not stop; a plain draft from the profile takes its place', async () => {
      const bad = GOOD.replace(
        'I am comfortable with Python.',
        'I have used PyTorch and TensorFlow and know Rahul well.',
      ).replace('Hi Rahul', 'Hi Rahul');
      transport.script(draftOf(bad));
      const out = await write({ opportunityId: oppId, contactId });
      expect(out.writtenBy).toBe('FACTS');
      expect(out.notes.join(' ')).toMatch(/plain draft was written/);
      const stored = await prisma.emailDraft.findFirstOrThrow({
        where: { outreachId: out.outreachId },
      });
      expect(stored).toMatchObject({ isAiGenerated: false, promptVersion: null });
      expect(stored.body).not.toContain('PyTorch');
      // And whatever is stored passes the same checks a model's would have to.
      const loaded = await loadDraftSource(prisma, aliceId, { opportunityId: oppId, contactId });
      if (!loaded.ok) throw new Error('no source');
      expect(blocking(checkDraft(stored, buildDraftContext(loaded.source)))).toEqual([]);
    });

    it('refuses a claim of knowing the contact, and one about hiring that nothing supports', async () => {
      const rel = GOOD.replace(
        "I'm writing about",
        'It was great speaking with you last week. I am writing about',
      );
      transport.script(draftOf(rel));
      expect((await write({ companyId, contactId })).writtenBy).toBe('FACTS');
      const hire = GOOD.replace(
        "I'm writing about the Backend Intern role at Fit Co.",
        'I saw that you are hiring interns.',
      );
      transport.script(draftOf(hire));
      expect((await write({ companyId, contactId })).writtenBy).toBe('FACTS');
    });

    it('is not trusted to cite a fact it was never given', async () => {
      transport.script(
        draftOf(GOOD, 'Backend Intern at Fit Co', ['student.name', 'project:made-up']),
        draftOf(GOOD, 'Backend Intern at Fit Co', ['student.name', 'project:made-up']),
      );
      expect((await write({ opportunityId: oppId, contactId })).writtenBy).toBe('FACTS');
    });
  });

  describe('without a model', () => {
    it('writes a plain draft from the profile, and does not label it AI', async () => {
      transport.script(draftOf(GOOD));
      const out = await write({ opportunityId: oppId, contactId }, false);
      expect(out.writtenBy).toBe('FACTS');
      expect(transport.calls).toHaveLength(0);
      const stored = await prisma.emailDraft.findFirstOrThrow({
        where: { outreachId: out.outreachId },
      });
      expect(stored).toMatchObject({
        isAiGenerated: false,
        promptVersion: null,
        modelVersion: 'draft-checks@1',
      });
      expect(stored.body).toContain('Hi Rahul,');
      expect(stored.body).toContain('Ticket router: Cut triage time from 3 hours to 25 minutes');
    });

    it('does not call a model when the student asks for none', async () => {
      transport.script(draftOf(GOOD));
      await write({ opportunityId: oppId, contactId, useAi: false });
      expect(transport.calls).toHaveLength(0);
    });

    it('falls back when the model is down', async () => {
      transport.script(draftOf(GOOD));
      transport.fail = true;
      const out = await write({ opportunityId: oppId, contactId });
      expect(out.writtenBy).toBe('FACTS');
      expect(out.notes.join(' ')).toMatch(/did not answer/);
    });

    describe('the student’s note', () => {
      const note = 'I want a summer internship and am free from 15 June.';

      it('is shown to the model as the student’s own words, and what it states may be used', async () => {
        transport.script(
          draftOf(`${GOOD}\n\nI am free from 15 June.`, 'Backend Intern at Fit Co', [
            'student.name',
            'student.note',
          ]),
        );
        const out = await write({ opportunityId: oppId, contactId, guidance: note });
        expect(out.writtenBy).toBe('AI');
        const shown = transport.calls[0] ?? '';
        expect(shown).toContain('[student.note] ' + note);
        const row = await prisma.outreach.findUniqueOrThrow({ where: { id: out.outreachId } });
        expect(row.guidance).toBe(note);
        // The composer is given the same facts, so what it re-checks agrees with what was written.
        const body = (await get(`/outreach/${out.outreachId}`, a).expect(200)).body;
        expect(body.guidance).toBe(note);
        expect(body.issues.filter((i: { severity: string }) => i.severity === 'FIX')).toEqual([]);
        const job = await prisma.aIJob.findFirstOrThrow({
          where: { userId: aliceId, kind: 'EMAIL_DRAFT' },
          orderBy: { createdAt: 'desc' },
        });
        expect(job.promptVersion).toBe('email-draft@2');
      });

      it('does not let a figure the note never stated through', async () => {
        transport.script(
          draftOf(`${GOOD}\n\nI am free from 20 June.`, 'Backend Intern at Fit Co', [
            'student.name',
          ]),
          draftOf(GOOD),
        );
        const out = await write({ opportunityId: oppId, contactId, guidance: note });
        expect(out.notes.join(' ')).toMatch(/corrected/);
        expect(transport.calls).toHaveLength(2);
      });

      it('stays with a draft through new versions, until replaced or cleared', async () => {
        const first = await write({ opportunityId: oppId, contactId, guidance: note }, false);
        const stored = () =>
          prisma.outreach
            .findUniqueOrThrow({ where: { id: first.outreachId } })
            .then((r) => r.guidance);
        expect(await stored()).toBe(note);
        await write({ outreachId: first.outreachId }, false);
        expect(await stored()).toBe(note);
        await write({ outreachId: first.outreachId, guidance: 'Mention Python.' }, false);
        expect(await stored()).toBe('Mention Python.');
        await write({ outreachId: first.outreachId, guidance: '' }, false);
        expect(await stored()).toBeNull();
      });

      it('is also used by the last look before sending, so the two agree', async () => {
        const out = await write({ opportunityId: oppId, contactId, guidance: note }, false);
        const row = await prisma.outreach.findUniqueOrThrow({ where: { id: out.outreachId } });
        const loaded = await loadDraftSource(prisma, aliceId, {
          opportunityId: row.opportunityId,
          companyId: row.companyId,
          contactId: row.contactId,
          guidance: row.guidance,
        });
        expect(loaded.ok && loaded.source.guidance).toBe(note);
      });
    });

    it('can be addressed to the team when there is no contact yet', async () => {
      const out = await write({ companyId }, false);
      const stored = await prisma.emailDraft.findFirstOrThrow({
        where: { outreachId: out.outreachId },
      });
      expect(stored.body.startsWith('Hello Fit Co team,')).toBe(true);
      const body = (await get(`/outreach/${out.outreachId}`, a).expect(200)).body;
      expect(body).toMatchObject({ contact: null, recipientHasEmail: false, opportunity: null });
    });

    it('a new version of a draft keeps its recipient and role', async () => {
      const first = await write({ opportunityId: oppId, contactId }, false);
      const again = await write({ outreachId: first.outreachId }, false);
      expect(again.outreachId).toBe(first.outreachId);
      const body = (await get(`/outreach/${first.outreachId}`, a).expect(200)).body;
      expect(body.versions).toHaveLength(2);
      expect(body.contact.name).toBe('Rahul Sharma');
    });

    it('will not write to a contact from another company', async () => {
      await expect(write({ companyId, contactId: otherContactId }, false)).rejects.toBeInstanceOf(
        DraftError,
      );
    });
  });

  describe('ownership (NFR-007)', () => {
    it('another student cannot read, edit, change or delete a draft', async () => {
      const mine = (await write({ opportunityId: oppId, contactId }, false)).outreachId;
      await get(`/outreach/${mine}`, m).expect(404);
      await send('patch', `/outreach/${mine}/draft`, m, { subject: 'x', body: 'y' }).expect(404);
      await send('patch', `/outreach/${mine}/recipient`, m, { contactId: null }).expect(404);
      await send('post', `/outreach/${mine}/draft/restore/1`, m).expect(404);
      await send('delete', `/outreach/${mine}`, m).expect(404);
      expect(((await get('/outreach', m).expect(200)).body as unknown[]).length).toBe(0);
    });

    it('a draft that has gone out can no longer be edited here', async () => {
      const id = (await write({ opportunityId: oppId, contactId }, false)).outreachId;
      await prisma.outreach.update({ where: { id }, data: { status: 'SENT' } });
      await send('patch', `/outreach/${id}/draft`, a, { subject: 'x', body: 'y' }).expect(409);
      await send('delete', `/outreach/${id}`, a).expect(409);
    });
  });
});
