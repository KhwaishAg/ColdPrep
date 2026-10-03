import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 1.2 exit conditions as tests:
 *   - skills, projects and experiences can be added, edited and deleted (§12.1)
 *   - a resume import saves only what was confirmed (FR-005)
 *   - profile change history is visible (FR-004)
 * plus the ownership boundaries NFR-007 requires of every new resource.
 */
describe('profile (FR-002 to FR-005)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `p-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `p-mallory-${run}@example.test`,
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

  describe('projects, experience and education persist and can be edited and removed', () => {
    it('adds, edits, lists and deletes a project', async () => {
      const created = await send('post', '/me/projects', a, {
        name: 'Ticket router',
        stack: ['Python'],
        metrics: ['cut triage time 40%'],
      }).expect(201);
      expect(created.body.name).toBe('Ticket router');

      await send('put', `/me/projects/${created.body.id}`, a, {
        name: 'Ticket router v2',
        stack: ['Python', 'SQL'],
        metrics: [],
      }).expect(200);

      const list = await get('/me/projects', a).expect(200);
      expect(list.body.map((p: { name: string }) => p.name)).toContain('Ticket router v2');

      await send('delete', `/me/projects/${created.body.id}`, a).expect(204);
      const after = await get('/me/projects', a).expect(200);
      expect(after.body.find((p: { id: string }) => p.id === created.body.id)).toBeUndefined();
    });

    it('rejects an invalid body with field-level details', async () => {
      const res = await send('post', '/me/projects', a, { name: '' }).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.details.name).toBeTruthy();
    });
  });

  describe('a second user cannot reach the first user’s profile data (NFR-007)', () => {
    it('cannot update or delete Alice’s project, and gets the same 404 as a miss', async () => {
      const project = await send('post', '/me/projects', a, {
        name: 'Private',
        stack: [],
        metrics: [],
      }).expect(201);

      const put = await send('put', `/me/projects/${project.body.id}`, m, {
        name: 'Hijacked',
        stack: [],
        metrics: [],
      }).expect(404);
      await send('delete', `/me/projects/${project.body.id}`, m).expect(404);
      const miss = await send('delete', '/me/projects/clzzzzzzzzzzzzzzzzzzzzzzzz', m).expect(404);
      expect(put.body.message).toBe(miss.body.message);

      const still = await prisma.project.findUniqueOrThrow({ where: { id: project.body.id } });
      expect(still.name).toBe('Private');
    });

    it('keeps Alice’s projects out of Mallory’s list', async () => {
      await send('post', '/me/projects', a, { name: 'Alice only', stack: [], metrics: [] }).expect(
        201,
      );
      const list = await get('/me/projects', m).expect(200);
      expect(list.body.some((p: { name: string }) => p.name === 'Alice only')).toBe(false);
    });

    it('refuses a skill that cites another user’s project as evidence', async () => {
      const project = await send('post', '/me/projects', a, {
        name: 'Alice proof',
        stack: [],
        metrics: [],
      }).expect(201);
      await send('post', '/me/skills', m, {
        skillName: 'Python',
        proficiency: 'PROFICIENT',
        projectIds: [project.body.id],
      }).expect(404);
    });
  });

  describe('skills and evidence (FR-003)', () => {
    it('resolves different spellings onto one catalogue row', async () => {
      await send('post', '/me/skills', a, {
        skillName: 'React.js',
        proficiency: 'FAMILIAR',
      }).expect(201);
      await send('post', '/me/skills', a, { skillName: 'react', proficiency: 'PROFICIENT' }).expect(
        201,
      );

      const mine = await get('/me/skills', a).expect(200);
      const reacts = mine.body.filter((s: { skill: { name: string } }) =>
        /react/i.test(s.skill.name),
      );
      expect(reacts).toHaveLength(1);
      expect(reacts[0].proficiency).toBe('PROFICIENT');
    });

    it('reports a skill with no evidence as unsupported in the summary', async () => {
      await send('post', '/me/skills', a, { skillName: 'Rust', proficiency: 'AWARE' }).expect(201);
      const summary = await get('/me/profile/summary', a).expect(200);
      expect(summary.body.unsupportedSkillCount).toBeGreaterThan(0);
    });

    it('links evidence the student owns', async () => {
      const project = await send('post', '/me/projects', a, {
        name: 'Proof',
        stack: [],
        metrics: [],
      }).expect(201);
      await send('post', '/me/skills', a, {
        skillName: 'Go',
        proficiency: 'FAMILIAR',
        projectIds: [project.body.id],
      }).expect(201);
      const mine = await get('/me/skills', a).expect(200);
      const go = mine.body.find((s: { skill: { name: string } }) => s.skill.name === 'Go');
      expect(go.evidence.map((e: { projectId: string }) => e.projectId)).toContain(project.body.id);
    });
  });

  describe('change history (FR-004)', () => {
    it('records changes with a human summary, visible only to their owner', async () => {
      await send('patch', '/me/profile', a, { college: 'Sample Institute', cgpa: 8.4 }).expect(200);
      const mine = await get('/me/profile/history', a).expect(200);
      expect(mine.body.length).toBeGreaterThan(0);
      expect(mine.body.some((c: { summary: string }) => /college/i.test(c.summary))).toBe(true);

      const theirs = await get('/me/profile/history', m).expect(200);
      expect(theirs.body.some((c: { summary: string }) => /college/i.test(c.summary))).toBe(false);
    });
  });

  describe('resume import saves only what was confirmed (FR-005)', () => {
    it('refuses a file that is not a PDF or Word document, whatever it is called', async () => {
      const res = await request(app.getHttpServer())
        .post('/me/resumes')
        .set('Cookie', a)
        .attach('file', Buffer.from('MZ\x90\x00 definitely an executable'), {
          filename: 'resume.pdf',
          contentType: 'application/pdf',
        })
        .expect(400);
      expect(res.body.message).toMatch(/PDF or a Word/i);
    });

    it('writes nothing until confirm, then writes exactly the confirmed rows', async () => {
      const resume = await prisma.resume.create({
        data: {
          userId: (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id,
          label: 'r',
          fileName: 'r.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 10,
          storageKey: 'resumes/test',
          extraction: { skills: [{ name: 'Haskell' }, { name: 'Elixir' }] },
        },
      });

      const before = await get('/me/skills', a).expect(200);
      expect(before.body.some((s: { skill: { name: string } }) => s.skill.name === 'Haskell')).toBe(
        false,
      );

      // The student keeps one of the two suggestions.
      await send('post', `/me/resumes/${resume.id}/confirm`, a, {
        skills: [{ name: 'Haskell', proficiency: 'FAMILIAR' }],
      }).expect(201);

      const after = await get('/me/skills', a).expect(200);
      const names = after.body.map((s: { skill: { name: string } }) => s.skill.name);
      expect(names).toContain('Haskell');
      expect(names).not.toContain('Elixir');
    });

    it('does not let Mallory confirm Alice’s resume', async () => {
      const aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id;
      const resume = await prisma.resume.create({
        data: {
          userId: aliceId,
          label: 'r2',
          fileName: 'r2.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 10,
          storageKey: 'resumes/test2',
        },
      });
      await send('post', `/me/resumes/${resume.id}/confirm`, m, {
        skills: [{ name: 'Injected', proficiency: 'ADVANCED' }],
      }).expect(404);
    });

    it('says plainly that AI is not configured instead of failing opaquely', async () => {
      const aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id;
      const resume = await prisma.resume.create({
        data: {
          userId: aliceId,
          label: 'r3',
          fileName: 'r3.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 10,
          storageKey: 'k',
          textContent: 'x'.repeat(100),
        },
      });
      const res = await send('post', `/me/resumes/${resume.id}/extract`, a);
      // Either the deployment has a key (202/201) or it says so; never a 500.
      expect([200, 201, 412]).toContain(res.status);
    });
  });
});
