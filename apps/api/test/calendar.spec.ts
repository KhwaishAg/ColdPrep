import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  CalendarSyncRunner,
  OAuthStateSigner,
  TokenCipher,
  TokenManager,
  createFakeRegistries,
  deliverDueReminders,
  type SyncOutcome,
} from '@coldprep/integrations';
import { AppModule } from '../src/app.module';
import { env } from '../src/config/config.module';
import { IntegrationKit } from '../src/integrations/integration-kit';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 2.2 exit conditions:
 *   - a new OA event reaches the calendar and the connected provider calendar
 *   - disconnecting revokes access and deletes stored tokens
 *   - a provider failure leaves local data unchanged (SRS §7)
 * plus reminders (FR-045), notifications and ownership (NFR-007).
 *
 * Providers are fakes and the job queue is a recorder, so nothing here touches a
 * network or a running worker; the sync runner the worker uses is driven directly
 * with the jobs the API queued.
 */
interface QueuedJob {
  queue: string;
  name: string;
  userId: string;
  data: Record<string, unknown>;
}

describe('calendar, reminders and integrations (step 2.2)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `cal-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `cal-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';

  const queued: QueuedJob[] = [];
  const fakes = createFakeRegistries();
  let runner: CalendarSyncRunner;
  let signer: OAuthStateSigner;
  let cipher: TokenCipher;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IntegrationKit)
      .useFactory({
        inject: [PrismaService],
        factory: (db: PrismaService) => {
          cipher = TokenCipher.fromBase64(env().ENCRYPTION_KEY);
          signer = new OAuthStateSigner(env().ENCRYPTION_KEY);
          const tokens = new TokenManager(db, cipher, fakes.oauth);
          runner = new CalendarSyncRunner(db, tokens, fakes.calendars);
          return { cipher, signer, oauth: fakes.oauth, calendars: fakes.calendars, tokens };
        },
      })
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
    a = await signUp(alice);
    m = await signUp(mallory);
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: alice.email } })).id;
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

  const getQ = (path: string, cookie: string, query: Record<string, string>) =>
    request(app.getHttpServer()).get(path).query(query).set('Cookie', cookie);

  const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

  /** Runs what the API queued through the same runner the worker uses. */
  async function drain(isLastAttempt = true): Promise<SyncOutcome[]> {
    const outcomes: SyncOutcome[] = [];
    while (queued.length > 0) {
      const job = queued.shift() as QueuedJob;
      if (job.queue !== 'calendar-sync') continue;
      const d = job.data as {
        op: string;
        calendarEventId?: string;
        connectedAccountId?: string;
        providerEventId?: string;
      };
      outcomes.push(
        d.op === 'upsert'
          ? await runner.upsert(job.userId, d.calendarEventId as string, isLastAttempt)
          : await runner.remove(
              job.userId,
              {
                connectedAccountId: d.connectedAccountId as string,
                providerEventId: d.providerEventId as string,
              },
              isLastAttempt,
            ),
      );
    }
    return outcomes;
  }

  /** The full OAuth round trip, as the browser would make it. */
  async function connect(cookie: string, provider: 'google' | 'microsoft') {
    const start = await send('post', `/integrations/${provider}/connect`, cookie).expect(201);
    const state = new URL(start.body.authUrl).searchParams.get('state') as string;
    return request(app.getHttpServer())
      .get(`/integrations/${provider}/callback`)
      .query({ code: `code-${provider}`, state })
      .set('Cookie', cookie)
      .redirects(0);
  }

  describe('connecting a calendar', () => {
    it('sends the student to the provider, binding the flow to them', async () => {
      const start = await send('post', '/integrations/google/connect', a).expect(201);
      const url = new URL(start.body.authUrl);
      const state = signer.verify(url.searchParams.get('state') as string);
      expect(state).toMatchObject({ uid: aliceId, provider: 'GOOGLE' });
    });

    it('stores the connection with tokens encrypted, and never returns them', async () => {
      const res = await connect(a, 'google');
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/settings?section=calendar&connected=google');

      const row = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE' },
      });
      expect(row.status).toBe('CONNECTED');
      expect(row.capabilities).toContain('CALENDAR');
      // Encrypted at rest: neither token appears in the clear.
      expect(row.accessToken).not.toContain('access-for-');
      expect(row.refreshToken).not.toContain('refresh-for-');
      expect(cipher.decrypt(row.refreshToken as string, row.keyVersion, 'oauth:refresh')).toBe(
        'refresh-for-code-google',
      );

      const list = await get('/integrations', a).expect(200);
      const google = list.body.find((p: { provider: string }) => p.provider === 'GOOGLE');
      expect(google.account).toMatchObject({ email: 'student@example.test', status: 'CONNECTED' });
      const text = JSON.stringify(list.body);
      expect(text).not.toContain('access-for-');
      expect(text).not.toContain('refresh-for-');
      expect(text).not.toMatch(/accessToken|refreshToken/);

      // The first calendar connected becomes where events are pushed.
      const prefs = await get('/calendar/preferences', a).expect(200);
      expect(prefs.body.calendarAccountId).toBe(row.id);
    });

    it('records the connection in the audit trail without any token', async () => {
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { userId: aliceId, action: 'INTEGRATION_CONNECTED' },
      });
      expect(JSON.stringify(audit.metadata)).not.toMatch(/access-for|refresh-for/);
    });

    it('refuses a callback whose state belongs to someone else or has been altered', async () => {
      const start = await send('post', '/integrations/google/connect', a).expect(201);
      const aliceState = new URL(start.body.authUrl).searchParams.get('state') as string;

      // Mallory replays Alice's state: it is signed, but for another student.
      const replay = await request(app.getHttpServer())
        .get('/integrations/google/callback')
        .query({ code: 'x', state: aliceState })
        .set('Cookie', m)
        .redirects(0);
      expect(replay.headers.location).toContain('connect_error=invalid');

      const forged = await request(app.getHttpServer())
        .get('/integrations/google/callback')
        .query({ code: 'x', state: `${aliceState}tampered` })
        .set('Cookie', a)
        .redirects(0);
      expect(forged.headers.location).toContain('connect_error=invalid');

      expect(
        await prisma.connectedAccount.count({ where: { user: { email: mallory.email } } }),
      ).toBe(0);
    });

    it('treats the student declining as a normal outcome', async () => {
      const res = await request(app.getHttpServer())
        .get('/integrations/google/callback')
        .query({ error: 'access_denied' })
        .set('Cookie', a)
        .redirects(0);
      expect(res.headers.location).toContain('connect_error=denied');
    });

    it('rejects an unknown provider', async () => {
      await send('post', '/integrations/yahoo/connect', a).expect(400);
    });
  });

  describe('events and reminders (FR-045)', () => {
    it('creates an event with the default reminders, leaving out any already past', async () => {
      const far = await send('post', '/calendar/events', a, {
        title: 'Epsilon online assessment',
        category: 'ONLINE_ASSESSMENT',
        startsAt: inHours(72),
      }).expect(201);
      expect(far.body.syncStatus).toBe('LOCAL_ONLY');
      expect(
        far.body.reminders
          .map((r: { offsetMinutes: number }) => r.offsetMinutes)
          .sort((x: number, y: number) => y - x),
      ).toEqual([1440, 60]);

      // Starting in 30 minutes: "1 hour before" and "1 day before" are both already gone.
      const soon = await send('post', '/calendar/events', a, {
        title: 'Quick call',
        category: 'OTHER',
        startsAt: inHours(0.5),
      }).expect(201);
      expect(soon.body.reminders).toHaveLength(0);
    });

    it('honours reminders the student chooses, including none', async () => {
      const custom = await send('post', '/calendar/events', a, {
        title: 'Custom',
        category: 'PPT',
        startsAt: inHours(100),
        reminderOffsets: [180],
      }).expect(201);
      expect(custom.body.reminders).toHaveLength(1);
      expect(custom.body.reminders[0].offsetMinutes).toBe(180);

      const none = await send('post', '/calendar/events', a, {
        title: 'No reminders',
        category: 'PPT',
        startsAt: inHours(100),
        reminderOffsets: [],
      }).expect(201);
      expect(none.body.reminders).toHaveLength(0);
    });

    it('moves its reminders with the event, and cancels one that would now be in the past', async () => {
      const created = await send('post', '/calendar/events', a, {
        title: 'Moves',
        category: 'INTERVIEW',
        startsAt: inHours(72),
        reminderOffsets: [60, 1440],
      }).expect(201);

      const later = await send('patch', `/calendar/events/${created.body.id}`, a, {
        startsAt: inHours(96),
      }).expect(200);
      const hourBefore = later.body.reminders.find(
        (r: { offsetMinutes: number }) => r.offsetMinutes === 60,
      );
      expect(new Date(hourBefore.remindAt).getTime()).toBeCloseTo(
        new Date(later.body.startsAt).getTime() - 3_600_000,
        -3,
      );

      // Pulled forward to 5 hours away: "1 day before" is now behind us.
      const sooner = await send('patch', `/calendar/events/${created.body.id}`, a, {
        startsAt: inHours(5),
      }).expect(200);
      const byOffset = Object.fromEntries(
        sooner.body.reminders.map((r: { offsetMinutes: number; status: string }) => [
          r.offsetMinutes,
          r.status,
        ]),
      );
      expect(byOffset[1440]).toBe('CANCELLED');
      expect(byOffset[60]).toBe('SCHEDULED');
    });

    it('lists events in a window, including ones that span into it, and only mine', async () => {
      const from = new Date(Date.now() - 86_400_000).toISOString();
      const to = new Date(Date.now() + 10 * 86_400_000).toISOString();
      const mine = await getQ('/calendar/events', a, { from, to }).expect(200);
      expect(mine.body.length).toBeGreaterThan(0);
      const theirs = await getQ('/calendar/events', m, { from, to }).expect(200);
      expect(theirs.body).toEqual([]);

      // Anything over about three months is refused rather than loaded.
      await getQ('/calendar/events', a, {
        from,
        to: new Date(Date.now() + 400 * 86_400_000).toISOString(),
      }).expect(400);
    });
  });

  describe('upcoming events', () => {
    it('carry their reminders, so one opened from the list can be edited without losing them', async () => {
      await send('post', '/calendar/events', a, {
        title: 'Has reminders',
        category: 'OTHER',
        startsAt: inHours(60),
        reminderOffsets: [180, 60],
      }).expect(201);
      const upcoming = await get('/calendar/events/upcoming?limit=100', a).expect(200);
      const found = upcoming.body.find((e: { title: string }) => e.title === 'Has reminders');
      expect(
        found.reminders
          .map((r: { offsetMinutes: number }) => r.offsetMinutes)
          .sort((x: number, y: number) => y - x),
      ).toEqual([180, 60]);
    });
  });

  describe('delivering reminders', () => {
    async function dueReminder(
      userId: string,
      opts: { startsInMs: number; remindOffsetMs: number },
    ) {
      const event = await prisma.calendarEvent.create({
        data: {
          userId,
          title: `Due ${randomUUID().slice(0, 4)}`,
          category: 'ONLINE_ASSESSMENT',
          startsAt: new Date(Date.now() + opts.startsInMs),
        },
      });
      const reminder = await prisma.reminder.create({
        data: {
          userId,
          calendarEventId: event.id,
          remindAt: new Date(Date.now() + opts.remindOffsetMs),
          offsetMinutes: 60,
        },
      });
      return { event, reminder };
    }

    it('notifies once, and not again on the next sweep', async () => {
      const { event, reminder } = await dueReminder(aliceId, {
        startsInMs: 3_600_000,
        remindOffsetMs: -1000,
      });
      const first = await deliverDueReminders(prisma);
      expect(first.delivered).toBeGreaterThanOrEqual(1);
      expect((await prisma.reminder.findUniqueOrThrow({ where: { id: reminder.id } })).status).toBe(
        'SENT',
      );

      const notes = await prisma.notification.findMany({
        where: { userId: aliceId, title: event.title },
      });
      expect(notes).toHaveLength(1);
      expect(notes[0]?.body).toMatch(/Starts in (1 hour|60 minutes)|Starts in 59 minutes/);

      await deliverDueReminders(prisma);
      expect(
        await prisma.notification.count({ where: { userId: aliceId, title: event.title } }),
      ).toBe(1);
    });

    it('cannot double-deliver when two sweeps run at once', async () => {
      const { event } = await dueReminder(aliceId, {
        startsInMs: 7_200_000,
        remindOffsetMs: -1000,
      });
      await Promise.all([
        deliverDueReminders(prisma),
        deliverDueReminders(prisma),
        deliverDueReminders(prisma),
      ]);
      expect(
        await prisma.notification.count({ where: { userId: aliceId, title: event.title } }),
      ).toBe(1);
    });

    it('does not remind about something that has already begun', async () => {
      const { event, reminder } = await dueReminder(aliceId, {
        startsInMs: -60_000,
        remindOffsetMs: -120_000,
      });
      await deliverDueReminders(prisma);
      expect((await prisma.reminder.findUniqueOrThrow({ where: { id: reminder.id } })).status).toBe(
        'CANCELLED',
      );
      expect(
        await prisma.notification.count({ where: { userId: aliceId, title: event.title } }),
      ).toBe(0);
    });

    it('delivers nothing while reminders are switched off, and does not lose them', async () => {
      await send('patch', '/calendar/preferences', a, { remindersEnabled: false }).expect(200);
      const { event, reminder } = await dueReminder(aliceId, {
        startsInMs: 3_600_000,
        remindOffsetMs: -1000,
      });
      await deliverDueReminders(prisma);
      expect(
        await prisma.notification.count({ where: { userId: aliceId, title: event.title } }),
      ).toBe(0);
      expect((await prisma.reminder.findUniqueOrThrow({ where: { id: reminder.id } })).status).toBe(
        'DISMISSED',
      );
      await send('patch', '/calendar/preferences', a, { remindersEnabled: true }).expect(200);
    });

    it('shows notifications in the top bar and lets them be marked read', async () => {
      const list = await get('/notifications', a).expect(200);
      expect(list.body.unreadCount).toBeGreaterThan(0);
      const ids = list.body.items.slice(0, 1).map((n: { id: string }) => n.id);

      // Mallory cannot mark Alice's notifications read.
      const theirs = await send('post', '/notifications/read', m, { ids }).expect(200);
      expect(theirs.body.marked).toBe(0);

      const mine = await send('post', '/notifications/read', a, { ids }).expect(200);
      expect(mine.body.marked).toBe(1);
      const all = await send('post', '/notifications/read', a, { all: true }).expect(200);
      expect(all.body.unreadCount).toBe(0);
      expect((await get('/notifications', m).expect(200)).body.items).toEqual([]);
    });
  });

  describe('pushing events to a connected calendar (FR-044)', () => {
    it('shows a new event on the provider calendar, and keeps it in step as it changes', async () => {
      const created = await send('post', '/calendar/events', a, {
        title: 'Epsilon OA',
        category: 'ONLINE_ASSESSMENT',
        startsAt: inHours(48),
        location: 'Lab 3',
        meetingUrl: 'https://assess.example/epsilon',
      }).expect(201);
      expect(created.body.syncStatus).toBe('LOCAL_ONLY');
      expect(queued).toHaveLength(0); // nothing is pushed unless asked

      const sync = await send('post', '/calendar/sync', a, { eventId: created.body.id }).expect(
        202,
      );
      expect(sync.body).toMatchObject({ queued: 1, provider: 'GOOGLE' });
      expect(
        (await get(`/calendar/events/${created.body.id}`, a).expect(200)).body.syncStatus,
      ).toBe('PENDING');

      expect(await drain()).toEqual([{ outcome: 'SYNCED' }]);
      const synced = (await get(`/calendar/events/${created.body.id}`, a).expect(200)).body;
      expect(synced).toMatchObject({ syncStatus: 'SYNCED', provider: 'GOOGLE', syncError: null });
      expect(fakes.calendars.GOOGLE.events.get(synced.providerEventId)).toMatchObject({
        title: 'Epsilon OA',
        location: 'Lab 3',
      });

      // Editing it updates the provider copy rather than adding a second one.
      await send('patch', `/calendar/events/${created.body.id}`, a, {
        title: 'Epsilon OA (moved)',
      }).expect(200);
      await drain();
      expect(fakes.calendars.GOOGLE.events.size).toBe(1);
      expect(fakes.calendars.GOOGLE.events.get(synced.providerEventId)?.title).toBe(
        'Epsilon OA (moved)',
      );

      // Deleting it removes the provider copy.
      await send('delete', `/calendar/events/${created.body.id}`, a).expect(204);
      await get(`/calendar/events/${created.body.id}`, a).expect(404);
      await drain();
      expect(fakes.calendars.GOOGLE.events.size).toBe(0);
    });

    it('pushes every upcoming event of an application at once', async () => {
      const company = await send('post', '/companies', a, {
        name: 'ZS',
        domain: `zs-${run}.example`,
      }).expect(201);
      const opp = await send('post', '/opportunities', a, {
        companyId: company.body.id,
        title: 'Analyst',
        type: 'FULL_TIME',
      }).expect(201);
      const application = await send('post', '/applications', a, {
        opportunityId: opp.body.id,
        channel: 'ON_CAMPUS',
      }).expect(201);
      for (const [title, hours] of [
        ['PPT', 24],
        ['OA', 48],
        ['Interview', 96],
      ] as const) {
        await send('post', '/calendar/events', a, {
          title,
          category: 'PPT',
          startsAt: inHours(hours),
          applicationId: application.body.id,
        }).expect(201);
      }
      await send('post', '/calendar/events', a, {
        title: 'Past',
        category: 'PPT',
        startsAt: inHours(-24),
        applicationId: application.body.id,
      }).expect(201);

      const sync = await send('post', '/calendar/sync', a, {
        applicationId: application.body.id,
      }).expect(202);
      expect(sync.body).toMatchObject({ queued: 3, total: 3 });
      await drain();
      expect(fakes.calendars.GOOGLE.events.size).toBe(3);
    });

    it('keeps the event exactly as it was when the provider fails, and says so', async () => {
      const created = await send('post', '/calendar/events', a, {
        title: 'Provider is down',
        category: 'INTERVIEW',
        startsAt: inHours(30),
        description: 'Round two',
      }).expect(201);
      await send('post', '/calendar/sync', a, { eventId: created.body.id }).expect(202);

      // Temporary trouble on a non-final attempt: retry, event unchanged and still "adding".
      fakes.calendars.GOOGLE.failNext('SERVER');
      const [retry] = await drain(false);
      expect(retry?.outcome).toBe('RETRY');
      const waiting = (await get(`/calendar/events/${created.body.id}`, a).expect(200)).body;
      expect(waiting.syncStatus).toBe('PENDING');

      // The final attempt fails: the event is untouched, marked failed, and the student is told.
      await send('post', '/calendar/sync', a, { eventId: created.body.id }).expect(202);
      fakes.calendars.GOOGLE.failNext('SERVER');
      const [final] = await drain(true);
      expect(final?.outcome).toBe('FAILED');

      const after = (await get(`/calendar/events/${created.body.id}`, a).expect(200)).body;
      expect(after).toMatchObject({
        title: 'Provider is down',
        description: 'Round two',
        category: 'INTERVIEW',
        syncStatus: 'FAILED',
      });
      expect(new Date(after.startsAt).getTime()).toBe(new Date(created.body.startsAt).getTime());
      expect(after.syncError).toMatch(/Google had a problem/);
      expect(after.syncError).not.toMatch(/503|SERVER/);
      const note = await prisma.notification.findFirst({
        where: { userId: aliceId, title: { contains: 'Provider is down' } },
      });
      expect(note?.body).toContain('still saved in ColdPrep');

      // Once the provider recovers, "Add to calendar" again succeeds.
      await send('post', '/calendar/sync', a, { eventId: created.body.id }).expect(202);
      expect(await drain()).toEqual([{ outcome: 'SYNCED' }]);
      expect(
        (await get(`/calendar/events/${created.body.id}`, a).expect(200)).body.syncStatus,
      ).toBe('SYNCED');
    });

    it('asks for a reconnect, rather than retrying, when the provider has revoked access', async () => {
      const created = await send('post', '/calendar/events', a, {
        title: 'Revoked',
        category: 'PPT',
        startsAt: inHours(30),
      }).expect(201);
      await send('post', '/calendar/sync', a, { eventId: created.body.id }).expect(202);
      fakes.calendars.GOOGLE.failNext('AUTH');
      const [outcome] = await drain(false); // not the last attempt, but AUTH is not retryable
      expect(outcome?.outcome).toBe('FAILED');

      const account = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE' },
      });
      expect(account.status).toBe('EXPIRED');
      expect(account.lastError).toMatch(/Reconnect/);
      // Restore it for the tests that follow.
      await prisma.connectedAccount.update({
        where: { id: account.id },
        data: { status: 'CONNECTED', lastError: null },
      });
    });

    it('refreshes an expired access token before pushing, and stores the new one encrypted', async () => {
      const account = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE' },
      });
      await prisma.connectedAccount.update({
        where: { id: account.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const before = fakes.oauth.GOOGLE.refreshCalls;

      const created = await send('post', '/calendar/events', a, {
        title: 'Needs refresh',
        category: 'PPT',
        startsAt: inHours(30),
      }).expect(201);
      await send('post', '/calendar/sync', a, { eventId: created.body.id }).expect(202);
      expect(await drain()).toEqual([{ outcome: 'SYNCED' }]);

      expect(fakes.oauth.GOOGLE.refreshCalls).toBe(before + 1);
      const row = await prisma.connectedAccount.findUniqueOrThrow({ where: { id: account.id } });
      expect(row.accessToken).not.toContain('refreshed-');
      expect(cipher.decrypt(row.accessToken as string, row.keyVersion, 'oauth:access')).toMatch(
        /^refreshed-/,
      );
      expect(row.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    });

    it('says no calendar is connected, rather than failing silently', async () => {
      const created = await send('post', '/calendar/events', m, {
        title: 'Mine',
        category: 'PPT',
        startsAt: inHours(30),
      }).expect(201);
      const res = await send('post', '/calendar/sync', m, { eventId: created.body.id }).expect(412);
      expect(res.body.message).toMatch(/not connected yet/);
    });

    it('mirrors every new event, drive events included, when the student asks for that', async () => {
      await send('patch', '/calendar/preferences', a, { calendarAutoSync: true }).expect(200);
      const before = queued.length;

      const quick = await send('post', '/calendar/events', a, {
        title: 'Auto',
        category: 'PPT',
        startsAt: inHours(40),
      }).expect(201);
      expect(queued.length).toBe(before + 1);
      expect(quick.body.syncStatus).toBe('PENDING');

      // An OA scheduled on a campus drive goes the same way, and gets reminders.
      const drive = await send('post', '/campus/drives', a, {
        companyName: 'Auto Co',
        domain: `auto-${run}.example`,
        role: 'Engineer',
        rules: [],
      }).expect(201);
      const withOa = await send('post', `/campus/drives/${drive.body.id}/events`, a, {
        type: 'ONLINE_ASSESSMENT',
        startsAt: inHours(70),
      }).expect(201);
      const mirror = await prisma.calendarEvent.findFirstOrThrow({
        where: { campusEventId: withOa.body.events[0].id },
        include: { reminders: true },
      });
      expect(mirror.syncStatus).toBe('PENDING');
      expect(mirror.reminders.length).toBe(2);

      await drain();
      expect(
        (await prisma.calendarEvent.findUniqueOrThrow({ where: { id: mirror.id } })).syncStatus,
      ).toBe('SYNCED');

      // Deleting the drive's event removes the provider copy too.
      const providerId = (
        await prisma.calendarEvent.findUniqueOrThrow({ where: { id: mirror.id } })
      ).providerEventId as string;
      await send('delete', `/campus/events/${withOa.body.events[0].id}`, a).expect(200);
      await drain();
      expect(fakes.calendars.GOOGLE.events.has(providerId)).toBe(false);
      await send('patch', '/calendar/preferences', a, { calendarAutoSync: false }).expect(200);
    });
  });

  describe('disconnecting (exit condition)', () => {
    it('revokes access at the provider and deletes the stored tokens', async () => {
      const account = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'GOOGLE' },
      });
      const refreshToken = cipher.decrypt(
        account.refreshToken as string,
        account.keyVersion,
        'oauth:refresh',
      );

      const pending = await send('post', '/calendar/events', a, {
        title: 'Pending at disconnect',
        category: 'PPT',
        startsAt: inHours(30),
      }).expect(201);
      await send('post', '/calendar/sync', a, { eventId: pending.body.id }).expect(202);
      queued.length = 0; // never ran

      const res = await send('delete', '/integrations/google', a).expect(200);
      expect(res.body.revocation).toBe('REVOKED');
      expect(fakes.oauth.GOOGLE.revoked).toContain(refreshToken);

      const row = await prisma.connectedAccount.findUniqueOrThrow({ where: { id: account.id } });
      expect(row).toMatchObject({
        status: 'DISCONNECTED',
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
      });
      expect(row.disconnectedAt).not.toBeNull();
      expect((await get('/calendar/preferences', a).expect(200)).body.calendarAccountId).toBeNull();

      // A push that was waiting no longer claims to be on its way.
      expect(
        (await get(`/calendar/events/${pending.body.id}`, a).expect(200)).body.syncStatus,
      ).toBe('LOCAL_ONLY');
      const audit = await prisma.auditEvent.findFirst({
        where: { userId: aliceId, action: 'INTEGRATION_DISCONNECTED' },
      });
      expect(audit).not.toBeNull();

      // And nothing more can be pushed.
      await send('post', '/calendar/sync', a, { eventId: pending.body.id }).expect(412);
      await send('delete', '/integrations/google', a).expect(404);
    });

    it('says plainly when the provider offers no way to revoke, and still deletes the tokens', async () => {
      await connect(a, 'microsoft');
      const account = await prisma.connectedAccount.findFirstOrThrow({
        where: { userId: aliceId, provider: 'MICROSOFT' },
      });
      expect(account.status).toBe('CONNECTED');

      const res = await send('delete', '/integrations/microsoft', a).expect(200);
      expect(res.body.revocation).toBe('UNSUPPORTED');
      expect(res.body.message).toMatch(/remove ColdPrep from your Microsoft account permissions/);
      const row = await prisma.connectedAccount.findUniqueOrThrow({ where: { id: account.id } });
      expect(row.accessToken).toBeNull();
      expect(row.refreshToken).toBeNull();
    });

    it('still deletes the tokens when the provider cannot be reached', async () => {
      await connect(a, 'google');
      const original = fakes.oauth.GOOGLE.revoke.bind(fakes.oauth.GOOGLE);
      fakes.oauth.GOOGLE.revoke = () => Promise.reject(new Error('network down'));
      try {
        const res = await send('delete', '/integrations/google', a).expect(200);
        expect(res.body.revocation).toBe('FAILED');
        expect(res.body.message).toMatch(/could not reach Google/);
        const row = await prisma.connectedAccount.findFirstOrThrow({
          where: { userId: aliceId, provider: 'GOOGLE' },
        });
        expect(row.accessToken).toBeNull();
        expect(row.status).toBe('DISCONNECTED');
      } finally {
        fakes.oauth.GOOGLE.revoke = original;
      }
    });
  });

  describe('ownership (NFR-007)', () => {
    it("answers another student's event exactly like a missing one", async () => {
      const mine = await send('post', '/calendar/events', a, {
        title: 'Private',
        category: 'PPT',
        startsAt: inHours(30),
      }).expect(201);
      const missing = 'c'.repeat(25);
      const probe = async (method: 'get' | 'patch' | 'delete', body?: object) => {
        const real =
          method === 'get'
            ? await get(`/calendar/events/${mine.body.id}`, m)
            : await send(method, `/calendar/events/${mine.body.id}`, m, body);
        const fake =
          method === 'get'
            ? await get(`/calendar/events/${missing}`, m)
            : await send(method, `/calendar/events/${missing}`, m, body);
        expect(real.status).toBe(404);
        expect(real.body.message).toBe(fake.body.message);
      };
      await probe('get');
      await probe('patch', { title: 'Hijacked' });
      await probe('delete');

      // Mallory has a calendar connected, so the answer is about the event, not the account.
      await connect(m, 'google');
      await send('post', '/calendar/sync', m, { eventId: mine.body.id }).expect(404);

      const intact = (await get(`/calendar/events/${mine.body.id}`, a).expect(200)).body;
      expect(intact.title).toBe('Private');
    });

    it("will not point a student at someone else's connected account", async () => {
      await connect(a, 'google');
      const theirs = await prisma.connectedAccount.findFirstOrThrow({
        where: { user: { email: mallory.email }, provider: 'GOOGLE' },
      });
      await send('patch', '/calendar/preferences', a, { calendarAccountId: theirs.id }).expect(400);
    });
  });
});
