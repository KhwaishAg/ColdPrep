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
 * The step 1.1 exit condition, as a test:
 *
 *   "A second test user cannot read or change the first user's data, proven by
 *    an automated test."
 *
 * This is NFR-007 — server-side authorisation on every user-owned resource —
 * and it is the one property that cannot be checked by reading the code, since
 * the failure mode is a single query that forgets its `userId` filter.
 *
 * It runs against a real database and a real session cookie rather than a
 * mocked guard. A mock would prove the guard is wired up; only a real request
 * proves the query underneath it is scoped.
 */
describe('authorisation boundaries (NFR-007)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  /** Unique per run, so repeated runs do not collide on the email unique index. */
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };

  let aliceCookie = '';
  let malloryCookie = '';
  let aliceId = '';
  let aliceJobId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });

    // Mirrors main.ts: the auth handler reads the raw stream, so the JSON
    // parser has to skip its routes or every sign-in hangs.
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/auth')) return next();
      return parseJson(req, res, next);
    });

    await app.init();
    prisma = app.get(PrismaService);

    aliceCookie = await signUp(alice);
    malloryCookie = await signUp(mallory);

    const aliceUser = await prisma.user.findUniqueOrThrow({ where: { email: alice.email } });
    aliceId = aliceUser.id;

    // A row that unambiguously belongs to Alice.
    const job = await prisma.jobRecord.create({
      data: {
        userId: aliceId,
        queue: 'analytics',
        status: 'QUEUED',
        progressMessage: 'Alice only',
      },
    });
    aliceJobId = job.id;
  }, 60_000);

  afterAll(async () => {
    // Cascades clear sessions, accounts, audit events and the job record.
    await prisma.user.deleteMany({ where: { email: { in: [alice.email, mallory.email] } } });
    await app.close();
  });

  async function signUp(user: { email: string; password: string; name: string }): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', 'http://localhost:3000')
      .send(user)
      .expect(200);

    const cookies = response.headers['set-cookie'];
    expect(cookies, `sign-up for ${user.email} returned no session cookie`).toBeTruthy();
    return (Array.isArray(cookies) ? cookies : [cookies]).map((c) => c.split(';')[0]).join('; ');
  }

  describe('a signed-in user sees their own identity', () => {
    it('returns each user their own record, not the other one', async () => {
      const a = await request(app.getHttpServer())
        .get('/me')
        .set('Cookie', aliceCookie)
        .expect(200);
      const m = await request(app.getHttpServer())
        .get('/me')
        .set('Cookie', malloryCookie)
        .expect(200);

      expect(a.body.email).toBe(alice.email);
      expect(m.body.email).toBe(mallory.email);
      expect(a.body.id).not.toBe(m.body.id);
    });
  });

  describe("a second user cannot reach the first user's data", () => {
    it('lets Alice read her own job', async () => {
      const response = await request(app.getHttpServer())
        .get(`/jobs/${aliceJobId}`)
        .set('Cookie', aliceCookie)
        .expect(200);

      expect(response.body.jobId).toBe(aliceJobId);
    });

    it('refuses Mallory the same job, and does not confirm it exists', async () => {
      const response = await request(app.getHttpServer())
        .get(`/jobs/${aliceJobId}`)
        .set('Cookie', malloryCookie)
        .expect(404);

      // 404, not 403: a 403 would tell Mallory the id is real, which is itself
      // a disclosure. The message must not differ from a genuine miss either.
      expect(response.body.code).toBe('NOT_FOUND');

      const genuineMiss = await request(app.getHttpServer())
        .get('/jobs/clzzzzzzzzzzzzzzzzzzzzzzzz')
        .set('Cookie', malloryCookie)
        .expect(404);

      expect(response.body.message).toBe(genuineMiss.body.message);
    });

    it("keeps Alice's job out of Mallory's list", async () => {
      const response = await request(app.getHttpServer())
        .get('/jobs')
        .set('Cookie', malloryCookie)
        .expect(200);

      expect(response.body.every((job: { jobId: string }) => job.jobId !== aliceJobId)).toBe(true);
    });

    it("keeps Alice's audit trail out of Mallory's", async () => {
      const response = await request(app.getHttpServer())
        .get('/me/activity')
        .set('Cookie', malloryCookie)
        .expect(200);

      const ids = await prisma.auditEvent.findMany({
        where: { userId: aliceId },
        select: { id: true },
      });
      const aliceEventIds = new Set(ids.map((event) => event.id));

      expect(response.body.length).toBeGreaterThan(0);
      for (const event of response.body as { id: string }[]) {
        expect(aliceEventIds.has(event.id)).toBe(false);
      }
    });
  });

  describe('an unauthenticated request reaches nothing', () => {
    it.each([
      ['/me', 'the current user'],
      ['/me/activity', 'the audit trail'],
      ['/jobs', 'the job list'],
    ])('refuses %s without a session', async (path) => {
      await request(app.getHttpServer()).get(path).expect(401);
    });

    it('refuses a forged cookie', async () => {
      await request(app.getHttpServer())
        .get('/me')
        .set('Cookie', 'better-auth.session_token=not-a-real-token')
        .expect(401);
    });

    it('still serves the health endpoints, which are deliberately public', async () => {
      await request(app.getHttpServer()).get('/health/live').expect(200);
    });
  });

  describe('sessions end when they are signed out', () => {
    it('stops accepting the cookie after sign-out', async () => {
      const cookie = await signUp({
        email: `temp-${run}@example.test`,
        password: 'another-long-passphrase',
        name: 'Temp',
      });

      await request(app.getHttpServer()).get('/me').set('Cookie', cookie).expect(200);

      await request(app.getHttpServer())
        .post('/auth/sign-out')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', cookie)
        .expect(200);

      await request(app.getHttpServer()).get('/me').set('Cookie', cookie).expect(401);

      await prisma.user.deleteMany({ where: { email: `temp-${run}@example.test` } });
    }, 30_000);
  });
});
