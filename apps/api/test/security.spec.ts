import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ModulesContainer } from '@nestjs/core';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@coldprep/db';
import { buildDataExport, userOwnedModels } from '@coldprep/db';
import { eraseAccount, type MalwareScanner } from '@coldprep/integrations';
import {
  EXPORT_EXCLUDED_FIELDS,
  EXPORT_EXCLUDED_MODELS,
  SIGN_IN_FAILURE_LIMIT,
  SIGN_IN_FAILURE_WINDOW_MS,
  USER_JOB_LIMITS,
} from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ScanService } from '../src/common/scan.service';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public';
import { OBJECT_STORAGE_PORT } from '../src/profile/adapters/object-storage.port';
import { RateLimitedError } from '../src/common/errors';

/**
 * Step 6.1: each threat in SRS 8.1 has a named control and a test (Docs/SECURITY.md lists them).
 * This file is where the controls that have no better home are proven: the route sweep, the
 * origin guard, guessing a password, the limits on expensive work, uploads, the download of
 * a student's data and the deletion of an account.
 */
describe('security and privacy (step 6.1)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let scan: ScanService;
  const run = randomUUID().slice(0, 8);
  const queued: { queue: string; userId: string; data: Record<string, unknown> }[] = [];
  const stored = new Map<string, Buffer>();
  const mk = (n: string) => ({
    email: `sec-${n}-${run}@example.test`,
    password: 'correct-horse-battery',
    name: n,
  });
  const users = { alice: mk('alice'), mallory: mk('mallory') };
  let a = '';
  let m = '';
  let aliceId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JobsService)
      .useValue({
        enqueue: (args: { queue: string; userId: string; data: Record<string, unknown> }) => {
          queued.push({ queue: args.queue, userId: args.userId, data: args.data });
          return Promise.resolve({ jobId: randomUUID(), queue: args.queue, status: 'QUEUED' });
        },
        status: () => Promise.resolve({}),
        active: () => Promise.resolve([]),
        queueHealth: () => Promise.resolve({ reachable: true }),
      })
      .overrideProvider(OBJECT_STORAGE_PORT)
      .useValue({
        put: (r: { key: string; body: Buffer }) => {
          stored.set(r.key, r.body);
          return Promise.resolve({ key: r.key, sizeBytes: r.body.length });
        },
        get: (key: string) => {
          const body = stored.get(key);
          return body
            ? Promise.resolve({ body, contentType: 'application/json' })
            : Promise.reject(new Error('missing'));
        },
        signedUrl: () => Promise.resolve('http://example.invalid'),
        delete: (key: string) => {
          stored.delete(key);
          return Promise.resolve();
        },
        isReachable: () => Promise.resolve(true),
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/auth') ? next() : parseJson(req, res, next),
    );
    await app.init();
    prisma = app.get(PrismaService);
    scan = app.get(ScanService);
    process.env.DISABLE_RATE_LIMIT = 'true';
    a = await signUp(users.alice);
    m = await signUp(users.mallory);
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: users.alice.email } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.authFailure.deleteMany({ where: { email: { contains: `-${run}@` } } });
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'sec-', endsWith: `-${run}@example.test` } },
    });
    await app.close();
  });

  const ORIGIN = 'http://localhost:3000';
  async function signUp(user: { email: string; password: string; name: string }) {
    const res = await request(app.getHttpServer())
      .post('/auth/sign-up/email')
      .set('Origin', ORIGIN)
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
  const signIn = (email: string, password: string) =>
    request(app.getHttpServer())
      .post('/auth/sign-in/email')
      .set('Origin', ORIGIN)
      .send({ email, password });

  // ---- unauthorised access: every route needs a session (SRS 8.1, NFR-007) -------------------------

  describe('every route needs a session unless it is on the public list', () => {
    interface Route {
      method: string;
      path: string;
      isPublic: boolean;
    }
    const METHODS: Record<number, string> = {
      [RequestMethod.GET]: 'get',
      [RequestMethod.POST]: 'post',
      [RequestMethod.PUT]: 'put',
      [RequestMethod.PATCH]: 'patch',
      [RequestMethod.DELETE]: 'delete',
    };

    const catchAll: string[] = [];
    function routes(): Route[] {
      const found: Route[] = [];
      for (const module of app.get(ModulesContainer).values()) {
        for (const wrapper of module.controllers.values()) {
          const controller = wrapper.metatype;
          if (!controller) continue;
          const base = (Reflect.getMetadata(PATH_METADATA, controller) as string | undefined) ?? '';
          const classPublic = Boolean(Reflect.getMetadata(IS_PUBLIC_KEY, controller));
          for (const name of Object.getOwnPropertyNames(controller.prototype)) {
            const handler = controller.prototype[name] as object;
            const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
            const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
            if (method === RequestMethod.ALL) {
              catchAll.push(
                `/${[base, path ?? ''].filter(Boolean).join('/')}`.replace(/\/+/g, '/'),
              );
              continue;
            }
            if (method === undefined || METHODS[method] === undefined) continue;
            found.push({
              method: METHODS[method],
              path: `/${[base, path ?? ''].filter(Boolean).join('/')}`.replace(/\/+/g, '/'),
              isPublic: classPublic || Boolean(Reflect.getMetadata(IS_PUBLIC_KEY, handler)),
            });
          }
        }
      }
      return found;
    }

    it('finds the routes, and the public ones are exactly the ones meant to be', () => {
      const all = routes();
      expect(all.length).toBeGreaterThan(150);
      const open = all
        .filter((r) => r.isPublic)
        .map((r) => `${r.method} ${r.path}`)
        .sort();
      // Only health, for the load balancer, and the metrics page, which has its own token rule
      // (observability.spec.ts). Better Auth's own handler is a catch-all, below.
      expect(open.length).toBeGreaterThan(0);
      expect(open.every((p) => p.startsWith('get /health') || p.startsWith('get /metrics'))).toBe(
        true,
      );
      expect(catchAll).toEqual(['/auth/*splat']);
    });

    it('answers every other route with 401 and no cookie', async () => {
      const protectedRoutes = routes().filter((r) => !r.isPublic);
      const failures: string[] = [];
      for (const route of protectedRoutes) {
        const path = route.path.replace(/:[A-Za-z]+/g, 'x').replace(/\*[A-Za-z]*/g, 'x');
        const res = await (
          request(app.getHttpServer()) as unknown as Record<string, (p: string) => request.Test>
        )[route.method]!(path).send({});
        if (res.status !== 401)
          failures.push(`${route.method.toUpperCase()} ${path} -> ${res.status}`);
      }
      expect(failures).toEqual([]);
    }, 120_000);

    it('answers with 401 for a cookie that is not a session', async () => {
      await get('/me', 'better-auth.session_token=not-a-real-session').expect(401);
    });
  });

  // ---- CSRF (SRS 8.2) ---------------------------------------------------------------------------------

  describe('a request that changes something must come from ColdPrep', () => {
    it('refuses one a browser says came from another site', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Cookie', a)
        .set('Origin', 'https://evil.example')
        .send({ title: 'Planted' });
      expect(res.status).toBe(403);
      expect(await prisma.task.count({ where: { userId: aliceId, title: 'Planted' } })).toBe(0);
    });

    it('refuses a cross-site request that carries no origin but says it is cross-site', async () => {
      await request(app.getHttpServer())
        .delete('/tasks/x')
        .set('Cookie', a)
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(403);
    });

    it('lets the web app’s own origin through, and a script with no origin at all', async () => {
      await request(app.getHttpServer())
        .post('/tasks')
        .set('Cookie', a)
        .set('Origin', ORIGIN)
        .send({ title: 'From the app' })
        .expect(201);
      await send('post', '/tasks', a, { title: 'From a script' }).expect(201);
    });

    it('never gets in the way of reading', async () => {
      await request(app.getHttpServer())
        .get('/tasks/board')
        .set('Cookie', a)
        .set('Origin', 'https://evil.example')
        .expect(200);
    });
  });

  // ---- account takeover (SRS 8.1) -------------------------------------------------------------------------------

  describe('guessing at an account', () => {
    it('refuses a password everyone tries first, and one made of the person’s own name', async () => {
      const attempt = (password: string, name = 'Zed') =>
        request(app.getHttpServer())
          .post('/auth/sign-up/email')
          .set('Origin', ORIGIN)
          .send({
            email: `sec-weak-${randomUUID().slice(0, 6)}-${run}@example.test`,
            password,
            name,
          });
      const common = await attempt('password123');
      expect(common.status).toBe(400);
      expect(common.body.message).toMatch(/most common/);
      const own = await attempt('zebra-crossing-zed-2026', 'Zebra Crossing');
      expect(own.status).toBe(400);
      expect(own.body.message).toMatch(/name or email/);
      expect((await attempt('a-long-and-unusual-passphrase')).status).toBe(200);
    });

    it('pauses sign-in for an account after ten wrong passwords, even for the right one', async () => {
      const user = mk(`guess-${randomUUID().slice(0, 4)}`);
      await signUp(user);
      for (let i = 0; i < SIGN_IN_FAILURE_LIMIT; i += 1) {
        expect((await signIn(user.email, `wrong-password-${i}`)).status).toBe(401);
      }
      const paused = await signIn(user.email, user.password);
      expect(paused.status).toBe(429);
      expect(paused.body.message).toMatch(/Too many sign-in attempts/);
      // And it says so in the account's own history, once.
      const id = (await prisma.user.findUniqueOrThrow({ where: { email: user.email } })).id;
      await signIn(user.email, user.password);
      const events = await prisma.auditEvent.findMany({ where: { userId: id } });
      expect(events.filter((e) => e.action === 'AUTH_SIGN_IN_FAILED')).toHaveLength(
        SIGN_IN_FAILURE_LIMIT,
      );
      expect(events.filter((e) => e.action === 'AUTH_SIGN_IN_PAUSED')).toHaveLength(1);
    });

    it('lets it back in once the failures are old, and a good sign-in clears the count', async () => {
      const user = mk(`recover-${randomUUID().slice(0, 4)}`);
      await signUp(user);
      for (let i = 0; i < SIGN_IN_FAILURE_LIMIT; i += 1)
        await signIn(user.email, `wrong-${i}-password`);
      expect((await signIn(user.email, user.password)).status).toBe(429);
      await prisma.authFailure.updateMany({
        where: { email: user.email },
        data: { createdAt: new Date(Date.now() - SIGN_IN_FAILURE_WINDOW_MS - 60_000) },
      });
      expect((await signIn(user.email, user.password)).status).toBe(200);
      expect(await prisma.authFailure.count({ where: { email: user.email } })).toBe(0);
    });

    it('does not pause other accounts, and pauses an email with no account the same way', async () => {
      const ghost = `sec-ghost-${run}@example.test`;
      for (let i = 0; i < SIGN_IN_FAILURE_LIMIT; i += 1) await signIn(ghost, `nothing-here-${i}`);
      const res = await signIn(ghost, 'whatever-it-is-2026');
      expect(res.status).toBe(429);
      // Nobody can tell from this whether the account exists, and everyone else is untouched.
      expect((await signIn(users.alice.email, users.alice.password)).status).toBe(200);
    });
  });

  // ---- expensive operations (SRS 8.2) -------------------------------------------------------------------------------

  describe('limits on expensive work', () => {
    const queues = () =>
      Array.from(
        { length: 9 },
        () =>
          ({
            add: (_name: string, _data: unknown, opts: { jobId: string }) =>
              Promise.resolve({ id: opts.jobId }),
          }) as never,
      );
    const jobs = () =>
      new (JobsService as unknown as new (...a: unknown[]) => JobsService)(prisma, ...queues());
    const enqueue = (userId: string, idempotencyKey?: string) =>
      jobs().enqueue({ queue: 'ai', name: 'x', userId, data: {}, idempotencyKey });

    it('turns away a student who has asked too often this hour, and says when it frees up', async () => {
      const limit = USER_JOB_LIMITS.ai!.perHour;
      const user = await prisma.user.findUniqueOrThrow({ where: { email: users.mallory.email } });
      await prisma.jobRecord.createMany({
        data: Array.from({ length: limit }, () => ({
          userId: user.id,
          queue: 'ai',
          status: 'SUCCEEDED' as const,
        })),
      });
      const refused = await enqueue(user.id).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(RateLimitedError);
      expect((refused as RateLimitedError).message).toMatch(
        new RegExp(`limit of ${limit} AI requests this hour`),
      );
      expect((refused as RateLimitedError).retryAfterSeconds).toBeGreaterThan(0);
      expect((refused as RateLimitedError).status).toBe(429);
    });

    it('does not count work the system started, other queues, or other students', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: users.mallory.email } });
      // Mallory is at the limit, but a system job and another queue go through.
      await expect(enqueue(user.id, 'system:something')).resolves.toBeTruthy();
      await expect(
        jobs().enqueue({ queue: 'reminders', name: 'x', userId: user.id, data: {} }),
      ).resolves.toBeTruthy();
      await expect(enqueue(aliceId)).resolves.toBeTruthy();
    });

    it('answers with 429 and a Retry-After header', async () => {
      const { AllExceptionsFilter } = await import('../src/common/filters/all-exceptions.filter');
      const headers: Record<string, string> = {};
      let status = 0;
      const response = {
        setHeader: (k: string, v: string) => {
          headers[k] = v;
        },
        status: (code: number) => {
          status = code;
          return response;
        },
        header: () => response,
        json: () => response,
      };
      const host = {
        switchToHttp: () => ({
          getRequest: () => ({ headers: {}, method: 'POST', url: '/x' }),
          getResponse: () => response,
        }),
      };
      new AllExceptionsFilter(
        { warn: () => undefined, error: () => undefined } as never,
        { error: () => undefined } as never,
      ).catch(new RateLimitedError('Slow down.', 90), host as never);
      expect(status).toBe(429);
      expect(headers['Retry-After']).toBe('90');
    });
  });

  // ---- malicious uploads (SRS 7, SRS 8.1) -------------------------------------------------------------------------

  describe('uploads', () => {
    const upload = (cookie: string, body: Buffer, filename = 'resume.pdf') =>
      request(app.getHttpServer())
        .post('/me/resumes')
        .set('Cookie', cookie)
        .attach('file', body, { filename, contentType: 'application/pdf' });
    const fake = (verdict: Awaited<ReturnType<MalwareScanner['scan']>>): MalwareScanner => ({
      scan: () => Promise.resolve(verdict),
    });

    it('refuses a PDF that runs scripts, opens programs or hides files in itself', async () => {
      for (const risky of [
        '/JavaScript (app.alert(1))',
        '/JS (x)',
        '/Launch << /F (cmd.exe) >>',
        '/EmbeddedFile',
      ]) {
        const res = await upload(
          a,
          Buffer.from(`%PDF-1.4\n1 0 obj << ${risky} >> endobj\n%%EOF`),
        ).expect(400);
        expect(res.body.message).toMatch(/scripts or embedded files/);
      }
    });

    it('refuses a Word file that is not one, and one with macros', async () => {
      const zipOnly = Buffer.concat([
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        Buffer.from('not word at all'),
      ]);
      expect((await upload(a, zipOnly, 'cv.docx').expect(400)).body.message).toMatch(
        /PDF or a Word/,
      );
      const withMacros = Buffer.concat([
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        Buffer.from('word/document.xml word/vbaProject.bin'),
      ]);
      expect((await upload(a, withMacros, 'cv.docx').expect(400)).body.message).toMatch(/macros/);
    });

    it('refuses a file the scanner flags, and says nothing about what it found', async () => {
      scan.use(fake({ status: 'infected', signature: 'Eicar-Test-Signature' }));
      const res = await upload(
        a,
        Buffer.from('%PDF-1.4\nharmless looking text for the scanner to flag\n%%EOF'),
      ).expect(400);
      expect(res.body.message).toMatch(/virus scanner flagged/);
      expect(JSON.stringify(res.body)).not.toMatch(/Eicar/);
    });

    it('accepts what it cannot scan when scanning is optional, and refuses it when it is required', async () => {
      scan.use(fake({ status: 'unavailable', reason: 'down' }));
      // Optional, the default: the file goes on to the checks after the scan, which this one fails.
      const optional = await upload(a, Buffer.from('%PDF-1.4\nshort\n%%EOF')).expect(400);
      expect(optional.body.message).toMatch(/could not be opened|could not read any text/);
      scan.useMode('required');
      const required = await upload(a, Buffer.from('%PDF-1.4\nshort\n%%EOF')).expect(400);
      expect(required.body.message).toMatch(/could not be checked for viruses/);
      scan.useMode('off');
      scan.use(fake({ status: 'infected', signature: 'X' }));
      expect(
        (await upload(a, Buffer.from('%PDF-1.4\nshort\n%%EOF')).expect(400)).body.message,
      ).toMatch(/could not be opened|could not read any text/);
    });

    it('records a clean scan, and a file that was not scanned, for what each is', async () => {
      const service = scan;
      scan.useMode(null);
      scan.use(fake({ status: 'clean' }));
      expect(await service.check(Buffer.from('x'))).toBe('clean');
      scan.use(fake({ status: 'unavailable', reason: 'down' }));
      expect(await service.check(Buffer.from('x'))).toBe('not-scanned');
    });

    afterAll(() => {
      scan.use(null);
      scan.useMode(null);
    });
  });

  // ---- sensitive information in logs and prompts (SRS 8.1, NFR-009, NFR-013) --------------------------------------

  describe('what is never recorded', () => {
    it('keeps passwords and tokens out of the audit trail', async () => {
      const rows = await prisma.auditEvent.findMany({ where: { userId: aliceId } });
      const text = JSON.stringify(rows);
      expect(text).not.toContain(users.alice.password);
      expect(text).not.toMatch(/accessToken|refreshToken|Bearer /);
    });

    it('records a delete by what it was and its id, never what it said', async () => {
      const task = (await send('post', '/tasks', a, { title: 'Secret plan to resign' }).expect(201))
        .body;
      await send('delete', `/tasks/${task.id}`, a).expect(204);
      const event = await prisma.auditEvent.findFirstOrThrow({
        where: { userId: aliceId, action: 'RESOURCE_DELETED', entityId: task.id },
      });
      expect(event.entityType).toBe('tasks');
      expect(JSON.stringify(event)).not.toContain('resign');
    });

    it('does not record a delete that did not happen', async () => {
      const before = await prisma.auditEvent.count({
        where: { userId: aliceId, action: 'RESOURCE_DELETED' },
      });
      await send('delete', '/tasks/does-not-exist-anywhere', a).expect(404);
      await send('delete', '/tasks/another-students-task', m).expect(404);
      expect(
        await prisma.auditEvent.count({ where: { userId: aliceId, action: 'RESOURCE_DELETED' } }),
      ).toBe(before);
    });
  });

  // ---- data export (SRS 8.2, NFR-008) ------------------------------------------------------------------------------------

  describe('data export', () => {
    it('names only tables that exist, and leaves out credentials and bookkeeping', () => {
      const names = new Set(Prisma.dmmf.datamodel.models.map((x) => x.name));
      for (const model of [...EXPORT_EXCLUDED_MODELS, ...Object.keys(EXPORT_EXCLUDED_FIELDS)]) {
        expect(names.has(model), `${model} is not a model`).toBe(true);
      }
      for (const secret of ['Account', 'Session', 'TwoFactor']) {
        expect(EXPORT_EXCLUDED_MODELS).toContain(secret);
      }
    });

    it('holds everything the student owns, and no token or password', async () => {
      const u = mk(`export-${randomUUID().slice(0, 4)}`);
      const cookie = await signUp(u);
      const id = (await prisma.user.findUniqueOrThrow({ where: { email: u.email } })).id;
      const company = (await send('post', '/companies', cookie, { name: 'Export Co' }).expect(201))
        .body.id;
      await send('post', '/tasks', cookie, { title: 'Export task' }).expect(201);
      await prisma.connectedAccount.create({
        data: {
          userId: id,
          provider: 'GOOGLE',
          capabilities: ['MAIL_SEND'],
          grantedScopes: [],
          accountEmail: 'me@example.com',
          providerAccountId: `g-${run}`,
          status: 'CONNECTED',
          accessToken: 'SECRET-ACCESS-TOKEN-VALUE',
          refreshToken: 'SECRET-REFRESH-TOKEN-VALUE',
          keyVersion: 1,
        } as never,
      });

      const { document, counts } = await buildDataExport(prisma as never, id, {
        excludedModels: EXPORT_EXCLUDED_MODELS,
        excludedFields: EXPORT_EXCLUDED_FIELDS,
      });
      const text = JSON.stringify(document);
      expect(document.user.email).toBe(u.email);
      expect(counts.Company).toBe(1);
      expect(counts.Task).toBe(1);
      expect(counts.ConnectedAccount).toBe(1);
      expect(text).toContain('Export Co');
      expect(text).toContain('me@example.com');
      expect(text).not.toContain('SECRET-ACCESS-TOKEN-VALUE');
      expect(text).not.toContain('SECRET-REFRESH-TOKEN-VALUE');
      expect(text).not.toContain(u.password);
      for (const excluded of EXPORT_EXCLUDED_MODELS)
        expect(document.data[excluded]).toBeUndefined();
      expect(company).toBeTruthy();
    });

    it('includes every table that carries a userId, so a new table cannot be forgotten', () => {
      const covered = userOwnedModels().filter((x) => !EXPORT_EXCLUDED_MODELS.includes(x));
      expect(covered.length).toBeGreaterThan(40);
      for (const needed of [
        'Company',
        'Application',
        'Task',
        'EmailMessage',
        'AssessmentRecord',
        'PreparationPlan',
        'StudySession',
        'Resume',
      ]) {
        expect(covered).toContain(needed);
      }
    });

    it('is asked for once at a time, and served only to its owner while its link lasts', async () => {
      queued.length = 0;
      const first = (await send('post', '/me/privacy/exports', a).expect(201)).body;
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({
        queue: 'privacy',
        data: { kind: 'EXPORT', exportId: first.exportId },
      });
      const again = (await send('post', '/me/privacy/exports', a).expect(201)).body;
      expect(again.exportId).toBe(first.exportId);
      expect(queued).toHaveLength(1);
      await get(`/me/privacy/exports/${first.exportId}/download`, a).expect(409);

      // The worker finishes it.
      stored.set(
        `exports/${aliceId}/${first.exportId}.json`,
        Buffer.from('{"format":"coldprep-export@1"}'),
      );
      await prisma.dataExport.update({
        where: { id: first.exportId },
        data: {
          status: 'SUCCEEDED',
          storageKey: `exports/${aliceId}/${first.exportId}.json`,
          sizeBytes: 30,
          counts: { Task: 2 },
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      const list = (await get('/me/privacy/exports', a).expect(200)).body;
      expect(list[0]).toMatchObject({
        id: first.exportId,
        status: 'SUCCEEDED',
        downloadable: true,
        counts: { Task: 2 },
      });
      const file = await get(`/me/privacy/exports/${first.exportId}/download`, a).expect(200);
      expect(file.headers['content-disposition']).toMatch(
        /^attachment; filename="coldprep-export-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      expect(file.headers['cache-control']).toBe('no-store');
      expect(file.text).toContain('coldprep-export@1');
      await get(`/me/privacy/exports/${first.exportId}/download`, m).expect(404);
      expect(
        await prisma.auditEvent.count({
          where: { userId: aliceId, action: 'DATA_EXPORT_REQUESTED' },
        }),
      ).toBe(1);
    });

    it('stops being available after its day, and the file is removed', async () => {
      const e = await prisma.dataExport.create({
        data: {
          userId: aliceId,
          status: 'SUCCEEDED',
          storageKey: `exports/${aliceId}/old.json`,
          expiresAt: new Date(Date.now() - 1000),
        },
      });
      stored.set(`exports/${aliceId}/old.json`, Buffer.from('{}'));
      await get(`/me/privacy/exports/${e.id}/download`, a).expect(404);
      const privacy = app.get((await import('../src/privacy/privacy.service')).PrivacyService);
      expect(await privacy.removeExpired()).toBeGreaterThanOrEqual(1);
      expect(stored.has(`exports/${aliceId}/old.json`)).toBe(false);
    });
  });

  // ---- account deletion (SRS 8.2, NFR-008) ------------------------------------------------------------------------------------

  describe('account deletion', () => {
    it('is wired so that removing the account row removes everything under it', async () => {
      const rows = await prisma.$queryRaw<{ table: string; rule: string }[]>`
        SELECT conrelid::regclass::text AS "table", confdeltype::text AS rule
        FROM pg_constraint
        WHERE contype = 'f' AND confrelid = '"User"'::regclass`;
      expect(rows.length).toBeGreaterThan(40);
      expect(rows.filter((r) => r.rule !== 'c')).toEqual([]);
    });

    it('needs the password and the typed words, and does nothing without them', async () => {
      const u = mk(`stay-${randomUUID().slice(0, 4)}`);
      const cookie = await signUp(u);
      queued.length = 0;
      expect(
        (
          await send('post', '/me/privacy/delete-account', cookie, {
            password: 'not-my-password-2026',
            confirmation: 'delete my account',
          }).expect(400)
        ).body.message,
      ).toMatch(/not right/);
      await send('post', '/me/privacy/delete-account', cookie, {
        password: u.password,
        confirmation: 'yes please',
      }).expect(400);
      await send('post', '/me/privacy/delete-account', cookie, { password: u.password }).expect(
        400,
      );
      expect(queued).toHaveLength(0);
      await get('/me', cookie).expect(200);
    });

    it('signs the student out everywhere at once and starts the deletion', async () => {
      const u = mk(`gone-${randomUUID().slice(0, 4)}`);
      const first = await signUp(u);
      const second = (await signIn(u.email, u.password)).headers[
        'set-cookie'
      ] as unknown as string[];
      const other = second.map((c) => c.split(';')[0]).join('; ');
      const id = (await prisma.user.findUniqueOrThrow({ where: { email: u.email } })).id;
      queued.length = 0;

      const res = await send('post', '/me/privacy/delete-account', first, {
        password: u.password,
        confirmation: ' Delete My Account ',
      }).expect(201);
      expect(res.body.job).toMatchObject({ queue: 'privacy' });
      expect(queued[0]).toMatchObject({
        queue: 'privacy',
        userId: id,
        data: { kind: 'DELETE_ACCOUNT' },
      });
      await get('/me', first).expect(401);
      await get('/me', other).expect(401);
      expect(
        await prisma.auditEvent.count({
          where: { userId: id, action: 'ACCOUNT_DELETION_REQUESTED' },
        }),
      ).toBe(1);
    });

    it('then removes the account, its files and every record under it, and withdraws provider access', async () => {
      const u = mk(`erase-${randomUUID().slice(0, 4)}`);
      const cookie = await signUp(u);
      const id = (await prisma.user.findUniqueOrThrow({ where: { email: u.email } })).id;
      const co = (await send('post', '/companies', cookie, { name: 'Erase Co' }).expect(201)).body
        .id;
      const opp = (
        await send('post', '/opportunities', cookie, {
          companyId: co,
          title: 'Intern',
          type: 'INTERNSHIP',
        }).expect(201)
      ).body.id;
      const application = (
        await send('post', '/applications', cookie, {
          opportunityId: opp,
          channel: 'OFF_CAMPUS',
        }).expect(201)
      ).body.id;
      await send('post', '/memory/rounds', cookie, {
        applicationId: application,
        type: 'HR_INTERVIEW',
        occurredAt: new Date(Date.now() - 86_400_000).toISOString(),
        weaknesses: [{ label: 'Pacing' }],
      }).expect(201);
      await send('post', '/tasks', cookie, { title: 'Erase me' }).expect(201);
      await prisma.dataExport.create({ data: { userId: id, status: 'SUCCEEDED' } });

      const removed: string[] = [];
      const ports = {
        revokeAll: () => Promise.resolve({ revoked: 1, notRevoked: 1 }),
        deletePrefix: (prefix: string) => {
          removed.push(prefix);
          return Promise.resolve(2);
        },
      };
      const steps: string[] = [];
      const result = await eraseAccount(prisma as never, id, ports, (p, message) => {
        steps.push(`${p} ${message}`);
        return Promise.resolve();
      });
      expect(result).toEqual({ erased: true, files: 6, revoked: 1, notRevoked: 1 });
      expect(removed).toEqual([`resumes/${id}/`, `attachments/${id}/`, `exports/${id}/`]);
      expect(steps).toHaveLength(3);

      expect(await prisma.user.count({ where: { id } })).toBe(0);
      const client = prisma as unknown as Record<string, { count(a: object): Promise<number> }>;
      for (const model of userOwnedModels()) {
        const left = await client[model.charAt(0).toLowerCase() + model.slice(1)]!.count({
          where: { userId: id },
        });
        expect(left, `${model} still has rows`).toBe(0);
      }
      // And doing it again is not an error.
      expect(await eraseAccount(prisma as never, id, ports)).toMatchObject({ erased: false });
    });

    it('leaves the account in place when it cannot withdraw access or remove files', async () => {
      const u = mk(`keep-${randomUUID().slice(0, 4)}`);
      await signUp(u);
      const id = (await prisma.user.findUniqueOrThrow({ where: { email: u.email } })).id;
      const failing = {
        revokeAll: () => Promise.resolve({ revoked: 0, notRevoked: 0 }),
        deletePrefix: () => Promise.reject(new Error('storage down')),
      };
      await expect(eraseAccount(prisma as never, id, failing)).rejects.toThrow('storage down');
      expect(await prisma.user.count({ where: { id } })).toBe(1);
    });
  });
});
