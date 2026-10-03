import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { deriveStage, type StageEvent } from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 1.3 exit conditions:
 *   - an opportunity can be taken by hand from DISCOVERED to OFFER, with every
 *     step on the timeline
 *   - correcting a stage adds an event and removes none (FR-015, NFR-015)
 * plus ownership (NFR-007) and duplicate prevention by company domain.
 */
describe('companies, opportunities and applications (step 1.3)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `c-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `c-mallory-${run}@example.test`,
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

  async function makeOpportunity(cookie: string, domain: string) {
    const company = await send('post', '/companies', cookie, {
      name: `Co ${domain}`,
      domain,
    }).expect(201);
    const opportunity = await send('post', '/opportunities', cookie, {
      companyId: company.body.id,
      title: 'Backend intern',
      type: 'INTERNSHIP',
    }).expect(201);
    return { company: company.body, opportunity: opportunity.body };
  }

  describe('duplicate prevention by company domain', () => {
    it('refuses a second company with the same domain, and names the first', async () => {
      const first = await send('post', '/companies', a, {
        name: 'Stripe',
        domain: 'https://www.Stripe.com/jobs',
      }).expect(201);
      expect(first.body.domain).toBe('stripe.com');

      const dupe = await send('post', '/companies', a, {
        name: 'Stripe Inc',
        domain: 'stripe.com',
      }).expect(409);
      expect(dupe.body.message).toMatch(/already track Stripe/);
      expect(dupe.body.details.existingId[0]).toBe(first.body.id);
    });

    it('lets a different student track the same domain', async () => {
      await send('post', '/companies', m, { name: 'Stripe', domain: 'stripe.com' }).expect(201);
    });
  });

  describe('the manual pipeline (exit condition)', () => {
    it('takes an application from DISCOVERED to OFFER with every step on the timeline', async () => {
      const { opportunity } = await makeOpportunity(a, `pipeline-${run}.example`);
      const created = await send('post', '/applications', a, {
        opportunityId: opportunity.id,
      }).expect(201);
      expect(created.body.stage).toBe('DISCOVERED');

      const path = [
        'SAVED',
        'APPLIED',
        'ACKNOWLEDGED',
        'OA_PPT',
        'TECHNICAL_INTERVIEW',
        'HR_INTERVIEW',
        'OFFER',
      ];
      for (const toStage of path) {
        await send('post', `/applications/${created.body.id}/events`, a, { toStage }).expect(201);
      }

      const detail = await get(`/applications/${created.body.id}`, a).expect(200);
      expect(detail.body.stage).toBe('OFFER');
      expect(detail.body.outcome).toBe('OFFER');

      // One event for creation plus one per step, none missing.
      const stages = detail.body.events.map((e: { toStage: string }) => e.toStage);
      for (const stage of ['DISCOVERED', ...path]) expect(stages).toContain(stage);
      expect(detail.body.events).toHaveLength(path.length + 1);
    });

    it('records a skip forward, since campus drives do not follow one path', async () => {
      const { opportunity } = await makeOpportunity(a, `skip-${run}.example`);
      const created = await send('post', '/applications', a, {
        opportunityId: opportunity.id,
        channel: 'ON_CAMPUS',
      }).expect(201);
      await send('post', `/applications/${created.body.id}/events`, a, {
        toStage: 'OA_PPT',
      }).expect(201);
      expect((await get(`/applications/${created.body.id}`, a)).body.stage).toBe('OA_PPT');
    });

    it('refuses a second application for the same role', async () => {
      const { opportunity } = await makeOpportunity(a, `dupe-app-${run}.example`);
      await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201);
      const again = await send('post', '/applications', a, {
        opportunityId: opportunity.id,
      }).expect(409);
      expect(again.body.details.existingId[0]).toBeTruthy();
    });
  });

  describe('corrections preserve history (FR-015, NFR-015)', () => {
    it('refuses a backward move unless the student confirms it is a correction', async () => {
      const { opportunity } = await makeOpportunity(a, `corr-${run}.example`);
      const app1 = (
        await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201)
      ).body;
      await send('post', `/applications/${app1.id}/events`, a, { toStage: 'OFFER' }).expect(201);

      const refused = await send('post', `/applications/${app1.id}/events`, a, {
        toStage: 'TECHNICAL_INTERVIEW',
      }).expect(409);
      expect(refused.body.code).toBe('CORRECTION_REQUIRED');
    });

    it('adds a correction event and removes none', async () => {
      const { opportunity } = await makeOpportunity(a, `corr2-${run}.example`);
      const app1 = (
        await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201)
      ).body;
      await send('post', `/applications/${app1.id}/events`, a, {
        toStage: 'TECHNICAL_INTERVIEW',
      }).expect(201);
      await send('post', `/applications/${app1.id}/events`, a, { toStage: 'OFFER' }).expect(201);

      const before = (await get(`/applications/${app1.id}`, a)).body.events;

      await send('post', `/applications/${app1.id}/events`, a, {
        toStage: 'TECHNICAL_INTERVIEW',
        confirmCorrection: true,
        note: 'Marked offer by mistake',
      }).expect(201);

      const after = (await get(`/applications/${app1.id}`, a)).body;
      expect(after.stage).toBe('TECHNICAL_INTERVIEW');

      // Nothing removed: every earlier event is still there, unchanged.
      expect(after.events).toHaveLength(before.length + 1);
      for (const event of before) {
        expect(after.events.find((e: { id: string }) => e.id === event.id)).toBeTruthy();
      }

      const correction = after.events.find((e: { type: string }) => e.type === 'STAGE_CORRECTED');
      expect(correction.correctsEventId).toBeTruthy();
    });

    it('keeps the cached stage in step with the events (NFR-015)', async () => {
      const { opportunity } = await makeOpportunity(a, `derive-${run}.example`);
      const app1 = (
        await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201)
      ).body;
      await send('post', `/applications/${app1.id}/events`, a, { toStage: 'APPLIED' }).expect(201);
      await send('post', `/applications/${app1.id}/events`, a, { toStage: 'OFFER' }).expect(201);
      await send('post', `/applications/${app1.id}/events`, a, {
        toStage: 'OA_PPT',
        confirmCorrection: true,
      }).expect(201);

      const detail = (await get(`/applications/${app1.id}`, a)).body;
      const events: StageEvent[] = detail.events.map((e: Record<string, string | null>) => ({
        id: e.id,
        type: e.type,
        toStage: e.toStage,
        occurredAt: new Date(e.occurredAt as string),
        correctsEventId: e.correctsEventId,
      }));
      expect(deriveStage(events)).toBe(detail.stage);
    });

    it('writes an audit entry for a major status change', async () => {
      const { opportunity } = await makeOpportunity(a, `audit-${run}.example`);
      const app1 = (
        await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201)
      ).body;
      await send('post', `/applications/${app1.id}/events`, a, { toStage: 'APPLIED' }).expect(201);

      const user = await prisma.user.findUniqueOrThrow({ where: { email: alice.email } });
      const audit = await prisma.auditEvent.findFirst({
        where: { userId: user.id, action: 'APPLICATION_STAGE_CHANGED', entityId: app1.id },
      });
      expect(audit).toBeTruthy();
    });
  });

  describe('a second user cannot reach the first user’s pipeline (NFR-007)', () => {
    it('cannot read, move, note or archive Alice’s application, and gets the same 404 as a miss', async () => {
      const { opportunity } = await makeOpportunity(a, `own-${run}.example`);
      const app1 = (
        await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201)
      ).body;

      const read = await get(`/applications/${app1.id}`, m).expect(404);
      await send('post', `/applications/${app1.id}/events`, m, { toStage: 'OFFER' }).expect(404);
      await send('post', `/applications/${app1.id}/notes`, m, { body: 'hi' }).expect(404);
      await send('patch', `/applications/${app1.id}/archive`, m, { isArchived: true }).expect(404);

      const miss = await get('/applications/clzzzzzzzzzzzzzzzzzzzzzzzz', m).expect(404);
      expect(read.body.message).toBe(miss.body.message);

      expect((await prisma.application.findUniqueOrThrow({ where: { id: app1.id } })).stage).toBe(
        'DISCOVERED',
      );
    });

    it('keeps Alice’s applications and companies out of Mallory’s lists', async () => {
      const list = await get('/applications', m).expect(200);
      expect(list.body).toHaveLength(0);
      const companies = await get('/companies', m).expect(200);
      expect(companies.body.every((c: { name: string }) => !c.name.startsWith('Co '))).toBe(true);
    });

    it('will not create an application on someone else’s opportunity', async () => {
      const { opportunity } = await makeOpportunity(a, `steal-${run}.example`);
      await send('post', '/applications', m, { opportunityId: opportunity.id }).expect(404);
    });

    it('will not hang an opportunity off someone else’s company', async () => {
      const company = await send('post', '/companies', a, {
        name: 'Alice Co',
        domain: `alice-co-${run}.example`,
      }).expect(201);
      await send('post', '/opportunities', m, {
        companyId: company.body.id,
        title: 'X',
        type: 'INTERNSHIP',
      }).expect(404);
    });
  });

  describe('deleting protects history', () => {
    it('refuses to delete a role that has an application', async () => {
      const { opportunity } = await makeOpportunity(a, `del-${run}.example`);
      await send('post', '/applications', a, { opportunityId: opportunity.id }).expect(201);
      await send('delete', `/opportunities/${opportunity.id}`, a).expect(409);
    });
  });
});
