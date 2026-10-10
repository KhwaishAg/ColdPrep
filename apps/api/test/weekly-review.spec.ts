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
 * The weekly review is counted from the student's own records and from no one else's, and its
 * advice names what it is about.
 */
describe('the weekly review', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const ORIGIN = 'http://localhost:3000';
  const users = {
    asha: {
      email: `rev-asha-${run}@example.test`,
      password: 'correct-horse-battery',
      name: 'Asha',
    },
    ravi: {
      email: `rev-ravi-${run}@example.test`,
      password: 'correct-horse-battery',
      name: 'Ravi',
    },
  };
  let a = '';
  let r = '';

  async function signUp(user: { email: string; password: string; name: string }) {
    const res = await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', ORIGIN)
      .send(user)
      .expect(200);
    const cookies = res.headers['set-cookie'];
    return (Array.isArray(cookies) ? cookies : [cookies]).map((c) => c.split(';')[0]).join('; ');
  }
  const send = (method: 'post' | 'patch', path: string, cookie: string, body: object) =>
    request(app.getHttpServer())[method](path).set('Cookie', cookie).send(body);
  const review = (cookie: string) =>
    request(app.getHttpServer()).get('/analytics/weekly-review').set('Cookie', cookie);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/auth') ? next() : parseJson(req, res, next),
    );
    await app.init();
    prisma = app.get(PrismaService);
    process.env.DISABLE_RATE_LIMIT = 'true';
    a = await signUp(users.asha);
    r = await signUp(users.ravi);
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'rev-', endsWith: `-${run}@example.test` } },
    });
    await app.close();
  });

  it('is quiet and says nothing invented for a student with no activity', async () => {
    const res = await review(r).expect(200);
    expect(res.body.quiet).toBe(true);
    expect(res.body.observations).toEqual([]);
    expect(res.body.nextWeek).toEqual([]);
    expect(res.body.metrics.map((m: { value: number }) => m.value)).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it('counts this week’s applications, moves and tasks, and nobody else’s', async () => {
    const company = (await send('post', '/companies', a, { name: 'Acme' }).expect(201)).body;
    const opp = (
      await send('post', '/opportunities', a, {
        companyId: company.id,
        title: 'Backend Intern',
        type: 'INTERNSHIP',
      }).expect(201)
    ).body;
    const application = (
      await send('post', '/applications', a, {
        opportunityId: opp.id,
        stage: 'APPLIED',
        channel: 'OFF_CAMPUS',
      }).expect(201)
    ).body;
    await send('post', `/applications/${application.id}/events`, a, {
      toStage: 'TECHNICAL_INTERVIEW',
    }).expect(201);

    const task = (
      await send('post', '/tasks', a, {
        title: 'Revise OS',
        dueAt: '2026-01-01T10:00:00.000Z',
      }).expect(201)
    ).body;
    const done = (await send('post', '/tasks', a, { title: 'Update resume' }).expect(201)).body;
    await send('patch', `/tasks/${done.id}`, a, { status: 'DONE' }).catch(() => undefined);
    await prisma.task.update({
      where: { id: done.id },
      data: { status: 'DONE', completedAt: new Date() },
    });

    const res = await review(a).expect(200);
    const by = Object.fromEntries(
      res.body.metrics.map((m: { key: string; value: number }) => [m.key, m.value]),
    );
    expect(by.applicationsAdded).toBe(1);
    expect(by.interviewsReached).toBe(1);
    expect(by.tasksDone).toBe(1);
    expect(res.body.quiet).toBe(false);
    expect(res.body.observations).toContain('You added 1 application but sent no outreach email.');
    const ids = res.body.nextWeek.map((x: { id: string }) => x.id);
    expect(ids).toContain('overdue');
    const overdue = res.body.nextWeek.find((x: { id: string }) => x.id === 'overdue');
    expect(overdue.detail).toContain('Revise OS');
    expect(overdue.href).toBe('/today');
    expect(res.body.nextWeek.length).toBeLessThanOrEqual(3);
    expect(task.id).toBeTruthy();

    // The other student is untouched by all of it.
    const other = await review(r).expect(200);
    expect(other.body.quiet).toBe(true);
  });

  it('needs a session', async () => {
    await request(app.getHttpServer()).get('/analytics/weekly-review').expect(401);
  });
});
