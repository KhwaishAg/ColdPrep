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
 * Importing a student's own spreadsheet: what the preview promises is what the import does, a
 * second import does nothing, nobody else's data is touched or matched, and every application
 * it makes has its own history (NFR-015).
 */
describe('importing a spreadsheet of applications', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const ORIGIN = 'http://localhost:3000';
  const users = {
    asha: {
      email: `imp-asha-${run}@example.test`,
      password: 'correct-horse-battery',
      name: 'Asha',
    },
    ravi: {
      email: `imp-ravi-${run}@example.test`,
      password: 'correct-horse-battery',
      name: 'Ravi',
    },
  };
  let a = '';
  let r = '';
  let ashaId = '';

  const sheet = [
    'Company,Role,Status,Type,Applied on,Notes',
    'Acme Labs,Backend Intern,Applied,Internship,2026-09-12,Referred by a senior',
    'Beta Works,Data Analyst,Online assessment cleared,Full time,,',
    ',Orphan role,Applied,,,',
    'Gamma,SDE Intern,Offer,Internship,,',
  ].join('\n');

  async function signUp(user: { email: string; password: string; name: string }) {
    const res = await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', ORIGIN)
      .send(user)
      .expect(200);
    const cookies = res.headers['set-cookie'];
    return (Array.isArray(cookies) ? cookies : [cookies]).map((c) => c.split(';')[0]).join('; ');
  }
  const post = (path: string, cookie: string, body: object) =>
    request(app.getHttpServer()).post(path).set('Cookie', cookie).send(body);
  const count = (userId: string) => prisma.application.count({ where: { userId } });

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
    ashaId = (await prisma.user.findUniqueOrThrow({ where: { email: users.asha.email } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'imp-', endsWith: `-${run}@example.test` } },
    });
    await app.close();
  });

  it('shows what would happen, row by row, and changes nothing', async () => {
    const before = await count(ashaId);
    const res = await post('/applications/import/preview', a, { csv: sheet }).expect(200);
    expect(res.body.counts).toEqual({ new: 3, exists: 0, invalid: 1 });
    const stages = res.body.rows.map((row: { company: string; stage: string }) => row.stage);
    expect(stages).toEqual(['APPLIED', 'OA_PPT', 'APPLIED', 'OFFER']);
    expect(res.body.rows[2].problems[0]).toBe('No company on this row.');
    expect(await count(ashaId)).toBe(before);
    expect(await prisma.company.count({ where: { userId: ashaId } })).toBe(0);
  });

  it('creates the company, the role and the application, with a history event each', async () => {
    const res = await post('/applications/import', a, { csv: sheet }).expect(201);
    expect(res.body).toMatchObject({ created: 3, existed: 0, skipped: 1, failed: 0 });
    expect(res.body.rows.find((x: { line: number }) => x.line === 4).message).toBe(
      'No company on this row.',
    );

    const apps = await prisma.application.findMany({
      where: { userId: ashaId },
      include: { opportunity: { include: { company: true } }, events: true },
    });
    expect(apps.map((x) => x.opportunity.company.name).sort()).toEqual([
      'Acme Labs',
      'Beta Works',
      'Gamma',
    ]);
    for (const application of apps) {
      expect(application.events).toHaveLength(1);
      expect(application.events[0]).toMatchObject({ type: 'CREATED', toStage: application.stage });
    }
    const acme = apps.find((x) => x.opportunity.company.name === 'Acme Labs');
    expect(acme?.stage).toBe('APPLIED');
    expect(acme?.notes).toContain('Imported from a spreadsheet.');
    expect(acme?.notes).toContain('Applied on 2026-09-12.');
    expect(acme?.notes).toContain('Referred by a senior');
    expect(apps.find((x) => x.opportunity.company.name === 'Gamma')?.outcome).toBe('OFFER');
  });

  it('does nothing the second time, and the preview says so', async () => {
    const before = await count(ashaId);
    const preview = await post('/applications/import/preview', a, { csv: sheet }).expect(200);
    expect(preview.body.counts).toEqual({ new: 0, exists: 3, invalid: 1 });
    const res = await post('/applications/import', a, { csv: sheet }).expect(201);
    expect(res.body).toMatchObject({ created: 0, existed: 3, skipped: 1 });
    expect(await count(ashaId)).toBe(before);
    expect(await prisma.company.count({ where: { userId: ashaId } })).toBe(3);
  });

  it('reuses a company the student already has, by name, and adds only the new role', async () => {
    const res = await post('/applications/import', a, {
      csv: 'Company,Role\nacme labs,Platform Intern\n',
    }).expect(201);
    expect(res.body.created).toBe(1);
    expect(await prisma.company.count({ where: { userId: ashaId, name: 'Acme Labs' } })).toBe(1);
    expect(
      await prisma.opportunity.count({
        where: { userId: ashaId, company: { name: 'Acme Labs' } },
      }),
    ).toBe(2);
  });

  it('never sees, matches or changes another student’s data', async () => {
    const ravi = (await prisma.user.findUniqueOrThrow({ where: { email: users.ravi.email } })).id;
    const preview = await post('/applications/import/preview', r, { csv: sheet }).expect(200);
    expect(preview.body.counts.exists).toBe(0);
    await post('/applications/import', r, { csv: sheet }).expect(201);
    expect(await count(ravi)).toBe(3);
    expect(await count(ashaId)).toBe(4);
    expect(await prisma.company.count({ where: { userId: ravi } })).toBe(3);
  });

  it('refuses a file with no company column, an empty file, and a request with no session', async () => {
    const res = await post('/applications/import/preview', a, { csv: 'Name,Thing\nx,y\n' }).expect(
      200,
    );
    expect(res.body.problems.join(' ')).toMatch(/Company/);
    expect(res.body.rows).toEqual([]);
    await post('/applications/import', a, { csv: '' }).expect(400);
    await request(app.getHttpServer())
      .post('/applications/import')
      .send({ csv: sheet })
      .expect(401);
  });
});
