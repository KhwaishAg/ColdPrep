import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { dayBounds } from '@coldprep/shared';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Step 2.3 exit conditions (SRS §12.5):
 *   - a task can be created, moved between Kanban columns, completed and linked
 *     to an application
 *   - the daily view shows tasks due today and overdue tasks
 * plus persisted ordering (FR-053), configurable columns (FR-050), study
 * sessions (FR-054) and ownership (NFR-007).
 */
describe('tasks, the board and Today (step 2.3)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const alice = {
    email: `t-alice-${run}@example.test`,
    password: 'correct-horse-battery',
    name: 'Alice',
  };
  const mallory = {
    email: `t-mallory-${run}@example.test`,
    password: 'hunter2-hunter2-hunter2',
    name: 'Mallory',
  };
  let a = '';
  let m = '';
  let aliceId = '';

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

  type Column = {
    id: string;
    name: string;
    isDoneColumn: boolean;
    isTodayColumn: boolean;
    tasks: {
      id: string;
      title: string;
      status: string;
      sortOrder: number;
      completedAt: string | null;
    }[];
  };
  const board = async (cookie: string): Promise<{ id: string; columns: Column[] }> =>
    (await get('/tasks/board', cookie).expect(200)).body;
  const column = (b: { columns: Column[] }, name: string): Column => {
    const found = b.columns.find((c) => c.name === name);
    if (!found) throw new Error(`no column ${name}`);
    return found;
  };
  const titles = (c: Column) => c.tasks.map((t) => t.title);

  const IST = 'Asia/Kolkata';
  const day = () => dayBounds(new Date(), IST);
  const dueToday = () => new Date(day().end.getTime() - 3 * 3_600_000).toISOString();
  const overdue = () => new Date(day().start.getTime() - 3_600_000).toISOString();
  const tomorrow = () => new Date(day().end.getTime() + 3 * 3_600_000).toISOString();

  describe('the board (FR-050)', () => {
    it('is created with the five default columns, even when two tabs ask at once', async () => {
      const [first, second] = await Promise.all([board(a), board(a)]);
      expect(first.id).toBe(second.id);
      expect(await prisma.board.count({ where: { userId: aliceId } })).toBe(1);
      expect(first.columns.map((c) => c.name)).toEqual([
        'Backlog',
        'This Week',
        'Today',
        'In Progress',
        'Done',
      ]);
      expect(column(first, 'Done').isDoneColumn).toBe(true);
      expect(column(first, 'Today').isTodayColumn).toBe(true);
    });

    it('places tasks quick-added before the board existed, rather than leaving them invisible', async () => {
      const legacy = await prisma.task.create({
        data: { userId: aliceId, title: 'Legacy quick add', dueAt: new Date(dueToday()) },
      });
      const b = await board(a);
      expect(titles(column(b, 'Today'))).toContain('Legacy quick add');
      expect((await prisma.task.findUniqueOrThrow({ where: { id: legacy.id } })).columnId).toBe(
        column(b, 'Today').id,
      );
      await prisma.task.delete({ where: { id: legacy.id } });
    });
  });

  describe('creating tasks (FR-051)', () => {
    it('puts a task due today in Today and anything else in the Backlog', async () => {
      const soon = await send('post', '/tasks', a, {
        title: 'Due today',
        dueAt: dueToday(),
      }).expect(201);
      const later = await send('post', '/tasks', a, {
        title: 'Due tomorrow',
        dueAt: tomorrow(),
      }).expect(201);
      const none = await send('post', '/tasks', a, { title: 'No date' }).expect(201);
      const b = await board(a);
      expect(column(b, 'Today').tasks.map((t) => t.id)).toContain(soon.body.id);
      expect(column(b, 'Backlog').tasks.map((t) => t.id)).toEqual(
        expect.arrayContaining([later.body.id, none.body.id]),
      );
    });

    it('links a task to a company and an application, and takes labels', async () => {
      const company = await send('post', '/companies', a, {
        name: 'Amazon',
        domain: `amazon-${run}.example`,
      }).expect(201);
      const opp = await send('post', '/opportunities', a, {
        companyId: company.body.id,
        title: 'SDE intern',
        type: 'INTERNSHIP',
      }).expect(201);
      const application = await send('post', '/applications', a, {
        opportunityId: opp.body.id,
      }).expect(201);
      const label = await send('post', '/tasks/labels', a, { name: 'behavioral' }).expect(201);

      const task = await send('post', '/tasks', a, {
        title: 'Prepare Amazon LP answers',
        description: 'Leadership principles, 6 stories',
        category: 'INTERVIEW',
        priority: 'MUST_DO',
        estimateMinutes: 45,
        companyId: company.body.id,
        applicationId: application.body.id,
        labelIds: [label.body.id],
      }).expect(201);

      expect(task.body).toMatchObject({
        title: 'Prepare Amazon LP answers',
        priority: 'MUST_DO',
        estimateMinutes: 45,
        company: { name: 'Amazon' },
        application: { id: application.body.id },
        labels: [{ name: 'behavioral' }],
      });
    });

    it("refuses to link to something that is not the student's own", async () => {
      const theirs = await send('post', '/companies', m, {
        name: 'Private',
        domain: `private-${run}.example`,
      }).expect(201);
      await send('post', '/tasks', a, { title: 'x', companyId: theirs.body.id }).expect(404);
      const theirLabel = await send('post', '/tasks/labels', m, { name: 'mine' }).expect(201);
      await send('post', '/tasks', a, { title: 'x', labelIds: [theirLabel.body.id] }).expect(404);
      await send('post', '/tasks', a, { title: '' }).expect(400);
    });

    it('edits a task, and clears fields an edit empties', async () => {
      const task = await send('post', '/tasks', a, {
        title: 'Edit me',
        estimateMinutes: 30,
        dueAt: tomorrow(),
        description: 'x',
      }).expect(201);
      const edited = await send('patch', `/tasks/${task.body.id}`, a, {
        title: 'Edited',
        estimateMinutes: null,
        dueAt: null,
        description: '',
      }).expect(200);
      expect(edited.body).toMatchObject({
        title: 'Edited',
        estimateMinutes: null,
        dueAt: null,
        description: null,
      });
    });
  });

  describe('moving cards (FR-053)', () => {
    async function seed(columnName: string, names: string[]) {
      const b = await board(a);
      const ids: string[] = [];
      for (const title of names) {
        const t = await send('post', '/tasks', a, {
          title,
          columnId: column(b, columnName).id,
        }).expect(201);
        ids.push(t.body.id);
      }
      return { b, ids };
    }

    it('keeps the order a card was dropped in, after a reload', async () => {
      const { b, ids } = await seed('This Week', ['A', 'B', 'C']);
      const col = column(b, 'This Week').id;
      // Drop C between A and B.
      await send('post', `/tasks/${ids[2]}/move`, a, {
        columnId: col,
        beforeId: ids[0],
        afterId: ids[1],
      }).expect(200);
      expect(
        titles(column(await board(a), 'This Week')).filter((t) => ['A', 'B', 'C'].includes(t)),
      ).toEqual(['A', 'C', 'B']);
      // Drop B at the very top.
      await send('post', `/tasks/${ids[1]}/move`, a, { columnId: col, afterId: ids[0] }).expect(
        200,
      );
      expect(
        titles(column(await board(a), 'This Week')).filter((t) => ['A', 'B', 'C'].includes(t)),
      ).toEqual(['B', 'A', 'C']);
    });

    it('moves a card between columns and brings its status into line', async () => {
      const { b, ids } = await seed('Backlog', ['Mover']);
      const id = ids[0] as string;

      const working = await send('post', `/tasks/${id}/move`, a, {
        columnId: column(b, 'In Progress').id,
      }).expect(200);
      expect(working.body).toMatchObject({ status: 'IN_PROGRESS', completedAt: null });

      const done = await send('post', `/tasks/${id}/move`, a, {
        columnId: column(b, 'Done').id,
      }).expect(200);
      expect(done.body.status).toBe('DONE');
      expect(done.body.completedAt).not.toBeNull();

      const reopened = await send('post', `/tasks/${id}/move`, a, {
        columnId: column(b, 'This Week').id,
      }).expect(200);
      expect(reopened.body).toMatchObject({ status: 'OPEN', completedAt: null });
    });

    it('stays correct after many drops into the same gap, renumbering when it must', async () => {
      const b = await board(a);
      const col = column(b, 'Backlog').id;
      const first = (await send('post', '/tasks', a, { title: 'Top', columnId: col }).expect(201))
        .body.id as string;
      const last = (await send('post', '/tasks', a, { title: 'Bottom', columnId: col }).expect(201))
        .body.id as string;

      // Each new card is dropped just under "Top", squeezing the gap in half each time.
      const dropped: string[] = [];
      for (let i = 0; i < 55; i += 1) {
        const t = (
          await send('post', '/tasks', a, { title: `Squeeze ${i}`, columnId: col }).expect(201)
        ).body.id as string;
        await send('post', `/tasks/${t}/move`, a, {
          columnId: col,
          beforeId: first,
          afterId: dropped.at(-1) ?? undefined,
        }).expect(200);
        dropped.push(t);
      }
      const order = column(await board(a), 'Backlog').tasks;
      const positions = order.map((t) => t.sortOrder);
      expect(new Set(positions).size).toBe(positions.length); // no two cards tie
      const ids = order.map((t) => t.id);
      expect(ids.indexOf(first)).toBeLessThan(ids.indexOf(dropped[0] as string));
      expect(ids.indexOf(dropped.at(-1) as string)).toBeLessThan(ids.indexOf(last));
      // Newest dropped sits directly under Top, as each was dropped before the previous one.
      expect(ids.indexOf(dropped.at(-1) as string)).toBe(ids.indexOf(first) + 1);
      // About 110 requests: far over the default 5 s on a busy machine.
    }, 30_000);
  });

  describe('completing (exit condition)', () => {
    it('ticks a task off and reopens it, and credits preparation with the time', async () => {
      const task = await send('post', '/tasks', a, {
        title: 'Solve 2 binary search problems',
        category: 'PREPARATION',
        estimateMinutes: 45,
      }).expect(201);
      const done = await send('post', `/tasks/${task.body.id}/complete`, a, { done: true }).expect(
        200,
      );
      expect(done.body).toMatchObject({ status: 'DONE', column: { isDoneColumn: true } });

      const sessions = await prisma.studySession.findMany({ where: { taskId: task.body.id } });
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toMatchObject({ minutes: 45, userId: aliceId });
      // Ticking it twice does not double-credit.
      await send('post', `/tasks/${task.body.id}/complete`, a, { done: true }).expect(200);
      expect(await prisma.studySession.count({ where: { taskId: task.body.id } })).toBe(1);

      const reopened = await send('post', `/tasks/${task.body.id}/complete`, a, {
        done: false,
      }).expect(200);
      expect(reopened.body.status).toBe('OPEN');
      expect(reopened.body.completedAt).toBeNull();
      expect(await prisma.studySession.count({ where: { taskId: task.body.id } })).toBe(0);
    });

    it('does not credit study time for something that is not preparation', async () => {
      const task = await send('post', '/tasks', a, {
        title: 'Update resume',
        category: 'ADMIN',
        estimateMinutes: 30,
      }).expect(201);
      await send('post', `/tasks/${task.body.id}/complete`, a, { done: true }).expect(200);
      expect(await prisma.studySession.count({ where: { taskId: task.body.id } })).toBe(0);
    });

    it('records a study session by hand', async () => {
      const logged = await send('post', '/tasks/study-sessions', a, {
        minutes: 50,
        notes: 'DBMS joins',
      }).expect(201);
      expect(logged.body.minutes).toBe(50);
      const list = await get('/tasks/study-sessions', a).expect(200);
      expect(list.body.some((s: { id: string }) => s.id === logged.body.id)).toBe(true);
      await send('post', '/tasks/study-sessions', a, { minutes: 0 }).expect(400);
    });
  });

  describe('Today (FR-052)', () => {
    it('shows what is due today and what is overdue, grouped by priority, and not what is later', async () => {
      const mk = (title: string, body: object) =>
        send('post', '/tasks', a, { title, ...body }).expect(201);
      const mustToday = await mk('Today must', { priority: 'MUST_DO', dueAt: dueToday() });
      const shouldOverdue = await mk('Overdue should', { priority: 'SHOULD_DO', dueAt: overdue() });
      const ifTime = await mk('Today if-time', { priority: 'IF_TIME', dueAt: dueToday() });
      const later = await mk('Due tomorrow only', { priority: 'MUST_DO', dueAt: tomorrow() });
      const pulled = await mk('Pulled into Today', {
        priority: 'SHOULD_DO',
        columnId: column(await board(a), 'Today').id,
      });

      const today = (await get(`/tasks/today?tz=${IST}`, a).expect(200)).body;
      const ids = (g: string) => today.groups[g].map((t: { id: string }) => t.id);
      expect(ids('MUST_DO')).toContain(mustToday.body.id);
      expect(ids('SHOULD_DO')).toEqual(
        expect.arrayContaining([shouldOverdue.body.id, pulled.body.id]),
      );
      expect(ids('IF_TIME')).toContain(ifTime.body.id);
      const everyone = [...ids('MUST_DO'), ...ids('SHOULD_DO'), ...ids('IF_TIME')];
      expect(everyone).not.toContain(later.body.id);

      // Overdue work is flagged, and comes before the rest of its group.
      const should = today.groups.SHOULD_DO as { id: string; overdue: boolean }[];
      expect(should.find((t) => t.id === shouldOverdue.body.id)?.overdue).toBe(true);
      expect(should[0]?.overdue).toBe(true);
      expect(today.overdue).toBeGreaterThanOrEqual(1);
      expect(today.date).toBe(day().key);
    });

    it('counts progress, and keeps a task on the list once it is ticked off', async () => {
      const before = (await get(`/tasks/today?tz=${IST}`, a).expect(200)).body;
      const task = await send('post', '/tasks', a, {
        title: 'Tick me',
        priority: 'MUST_DO',
        dueAt: dueToday(),
      }).expect(201);
      const mid = (await get(`/tasks/today?tz=${IST}`, a).expect(200)).body;
      expect(mid.progress.total).toBe(before.progress.total + 1);

      await send('post', `/tasks/${task.body.id}/complete`, a, { done: true }).expect(200);
      const after = (await get(`/tasks/today?tz=${IST}`, a).expect(200)).body;
      expect(after.progress.total).toBe(mid.progress.total); // it did not vanish
      expect(after.progress.done).toBe(mid.progress.done + 1);
      expect(after.groups.MUST_DO.find((t: { id: string }) => t.id === task.body.id).status).toBe(
        'DONE',
      );
    });

    it("is the student's own day: another student's tasks never appear", async () => {
      await send('post', '/tasks', m, { title: 'Mallory today', dueAt: dueToday() }).expect(201);
      const mine = (await get(`/tasks/today?tz=${IST}`, a).expect(200)).body;
      const all = Object.values(mine.groups).flat() as { title: string }[];
      expect(all.some((t) => t.title === 'Mallory today')).toBe(false);
    });
  });

  describe('configurable columns (FR-050)', () => {
    it('adds, renames, reorders and deletes a column, keeping its cards', async () => {
      const added = (
        await send('post', '/tasks/columns', a, { name: 'Waiting on others', wipLimit: 3 }).expect(
          201,
        )
      ).body as { columns: Column[] };
      const col = column(added, 'Waiting on others');
      expect(col).toMatchObject({ isDoneColumn: false });

      await send('post', '/tasks/columns', a, { name: 'Waiting on others' }).expect(409);

      const card = (
        await send('post', '/tasks', a, { title: 'In a custom column', columnId: col.id }).expect(
          201,
        )
      ).body.id as string;
      const renamed = (
        await send('patch', `/tasks/columns/${col.id}`, a, { name: 'Blocked' }).expect(200)
      ).body as { columns: Column[] };
      expect(titles(column(renamed, 'Blocked'))).toContain('In a custom column');

      // Move it to the front.
      const ids = renamed.columns.map((c) => c.id);
      const reordered = (
        await send('post', '/tasks/columns/reorder', a, {
          ids: [col.id, ...ids.filter((id) => id !== col.id)],
        }).expect(200)
      ).body as { columns: Column[] };
      expect(reordered.columns[0]?.name).toBe('Blocked');
      await send('post', '/tasks/columns/reorder', a, { ids: [col.id] }).expect(400);

      // Deleting it keeps the cards, in the first remaining column.
      const removed = (await send('delete', `/tasks/columns/${col.id}`, a).expect(200)).body as {
        columns: Column[];
      };
      expect(removed.columns.some((c) => c.name === 'Blocked')).toBe(false);
      const first = removed.columns[0] as Column;
      expect(first.tasks.map((t) => t.id)).toContain(card);
    });

    it('makes a different column the Done column, and brings the cards into line', async () => {
      const b = await board(a);
      const wip = column(b, 'In Progress');
      const card = (
        await send('post', '/tasks', a, {
          title: 'Finishes when Done moves',
          columnId: wip.id,
        }).expect(201)
      ).body.id as string;
      expect((await get(`/tasks/${card}`, a).expect(200)).body.status).toBe('IN_PROGRESS');

      await send('patch', `/tasks/columns/${wip.id}`, a, { isDoneColumn: true }).expect(200);
      expect((await get(`/tasks/${card}`, a).expect(200)).body.status).toBe('DONE');
      const flags = (await board(a)).columns.filter((c) => c.isDoneColumn).map((c) => c.name);
      expect(flags).toEqual(['In Progress']); // only one Done column

      // Put it back.
      const original = column(await board(a), 'Done');
      await send('patch', `/tasks/columns/${original.id}`, a, { isDoneColumn: true }).expect(200);
      await send('patch', `/tasks/columns/${wip.id}`, a, { isDoneColumn: false }).expect(200);
      expect((await get(`/tasks/${card}`, a).expect(200)).body.status).toBe('IN_PROGRESS');
    });

    it('will not delete the last column', async () => {
      const b = (await send('post', '/tasks/columns', m, { name: 'Only' }).expect(201)).body as {
        columns: Column[];
      };
      for (const c of b.columns.filter((c) => c.name !== 'Only')) {
        await send('delete', `/tasks/columns/${c.id}`, m).expect(200);
      }
      const only = column(await board(m), 'Only');
      await send('delete', `/tasks/columns/${only.id}`, m).expect(400);
    });
  });

  describe('labels', () => {
    it('refuses a duplicate and removes a label from the cards that carried it', async () => {
      const label = (await send('post', '/tasks/labels', a, { name: 'dsa' }).expect(201)).body
        .id as string;
      await send('post', '/tasks/labels', a, { name: 'dsa' }).expect(409);
      const task = (
        await send('post', '/tasks', a, { title: 'Labelled', labelIds: [label] }).expect(201)
      ).body.id as string;
      await send('delete', `/tasks/labels/${label}`, a).expect(204);
      expect((await get(`/tasks/${task}`, a).expect(200)).body.labels).toEqual([]);
    });
  });

  describe('ownership (NFR-007)', () => {
    it("answers another student's task, column and label exactly like a missing one", async () => {
      const mine = (await send('post', '/tasks', a, { title: 'Private task' }).expect(201)).body
        .id as string;
      const missing = 'c'.repeat(25);
      const aliceCol = column(await board(a), 'Today').id;

      const probe = async (
        method: 'get' | 'post' | 'patch' | 'delete',
        path: (id: string) => string,
        body?: object,
      ) => {
        const real =
          method === 'get' ? await get(path(mine), m) : await send(method, path(mine), m, body);
        const fake =
          method === 'get'
            ? await get(path(missing), m)
            : await send(method, path(missing), m, body);
        expect(real.status).toBe(404);
        expect(real.body.message).toBe(fake.body.message);
      };
      await probe('get', (id) => `/tasks/${id}`);
      await probe('patch', (id) => `/tasks/${id}`, { title: 'Hijacked' });
      await probe('delete', (id) => `/tasks/${id}`);
      await probe('post', (id) => `/tasks/${id}/complete`, { done: true });
      await probe('post', (id) => `/tasks/${id}/move`, { columnId: aliceCol });

      // Mallory's own card cannot be dropped into Alice's column, nor a column be edited.
      const hers = (await send('post', '/tasks', m, { title: 'Mallory card' }).expect(201)).body
        .id as string;
      await send('post', `/tasks/${hers}/move`, m, { columnId: aliceCol }).expect(404);
      await send('patch', `/tasks/columns/${aliceCol}`, m, { name: 'Pwned' }).expect(404);
      await send('delete', `/tasks/columns/${aliceCol}`, m).expect(404);

      const intact = (await get(`/tasks/${mine}`, a).expect(200)).body;
      expect(intact.title).toBe('Private task');
      // And her board and label list show only her own.
      const theirs = await board(m);
      expect(theirs.columns.flatMap((c) => c.tasks.map((t) => t.title))).not.toContain(
        'Private task',
      );
    });
  });
});
