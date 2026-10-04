import { Injectable } from '@nestjs/common';
import type { Prisma } from '@coldprep/db';
import {
  ORDER_STEP,
  PRIORITY_ORDER,
  belongsToToday,
  dayBounds,
  isOverdue,
  needsRebalance,
  orderBetween,
  rebalancedOrders,
  todayProgress,
  type ColumnInput,
  type LabelInput,
  type MoveTaskInput,
  type StudySessionInput,
  type TaskInput,
  type TodayQuery,
  type UpdateColumnInput,
  type UpdateTaskInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';

const DEFAULT_COLUMNS = [
  { name: 'Backlog', isDoneColumn: false, isTodayColumn: false },
  { name: 'This Week', isDoneColumn: false, isTodayColumn: false },
  { name: 'Today', isDoneColumn: false, isTodayColumn: true },
  { name: 'In Progress', isDoneColumn: false, isTodayColumn: false },
  { name: 'Done', isDoneColumn: true, isTodayColumn: false },
] as const;

const TASK_INCLUDE = {
  labels: { include: { label: true } },
  company: { select: { id: true, name: true, logoUrl: true } },
  application: {
    select: {
      id: true,
      opportunity: {
        select: { title: true, company: { select: { id: true, name: true, logoUrl: true } } },
      },
    },
  },
  topic: { select: { id: true, name: true, category: true } },
  column: { select: { id: true, name: true, isDoneColumn: true, isTodayColumn: true } },
} satisfies Prisma.TaskInclude;

type TaskRow = Prisma.TaskGetPayload<{ include: typeof TASK_INCLUDE }>;

/**
 * Tasks, the weekly board and the Today list (FR-050 to FR-054).
 *
 * The board is the one place a task's *position* lives. A task's status follows
 * its column — the Done column means done — so dragging a card to Done completes
 * it and dragging it back reopens it, with no second thing to keep in step.
 * Every query carries the owner (NFR-007), including the columns, which are
 * reached through their board.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
  ) {}

  // ---- the board ----------------------------------------------------------

  /** The student's board, created on first use with the five default columns (FR-050). */
  async ensureBoard(userId: string) {
    const existing = await this.findBoard(userId);
    if (existing) return existing;

    await this.prisma.$transaction(async (tx) => {
      // Two tabs opening the board for the first time must not make two boards.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`board:${userId}`}))`;
      const again = await tx.board.findFirst({ where: { userId, isDefault: true } });
      if (again) return;
      await tx.board.create({
        data: {
          userId,
          name: 'This week',
          isDefault: true,
          columns: {
            create: DEFAULT_COLUMNS.map((c, index) => ({ ...c, sortOrder: index })),
          },
        },
      });
    });
    return this.findBoardOrThrow(userId);
  }

  private findBoard(userId: string) {
    return this.prisma.board.findFirst({
      where: { userId, isDefault: true },
      include: { columns: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  private async findBoardOrThrow(userId: string) {
    const board = await this.findBoard(userId);
    if (!board) throw new NotFoundError('That board');
    return board;
  }

  /** The board with every open card in its column, and the labels in use. */
  async board(userId: string) {
    const board = await this.ensureBoard(userId);
    await this.adoptUnplaced(userId, board.columns);

    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        status: { not: 'CANCELLED' },
        // Finished cards stay on the board for a week, then drop off it (they still count in analytics).
        OR: [
          { status: { in: ['OPEN', 'IN_PROGRESS'] } },
          { completedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
        ],
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: TASK_INCLUDE,
    });
    const labels = await this.listLabels(userId);

    return {
      id: board.id,
      name: board.name,
      columns: board.columns.map((column) => ({
        ...column,
        tasks: tasks.filter((t) => t.columnId === column.id).map(presentTask),
      })),
      labels,
    };
  }

  /**
   * Tasks created before the board existed (quick add in 1.4) have no column.
   * They are placed on first view rather than left invisible.
   */
  private async adoptUnplaced(
    userId: string,
    columns: { id: string; isTodayColumn: boolean; isDoneColumn: boolean }[],
  ) {
    const unplaced = await this.prisma.task.findMany({
      where: { userId, columnId: null, status: { in: ['OPEN', 'IN_PROGRESS', 'DONE'] } },
      select: { id: true, status: true, dueAt: true },
    });
    if (unplaced.length === 0) return;
    const backlog = columns[0];
    const today = columns.find((c) => c.isTodayColumn) ?? backlog;
    const done = columns.find((c) => c.isDoneColumn) ?? backlog;
    const end = dayBounds(new Date()).end;
    for (const task of unplaced) {
      const target =
        task.status === 'DONE' ? done : task.dueAt && task.dueAt < end ? today : backlog;
      if (!target) continue;
      await this.prisma.task.update({
        where: { id: task.id },
        data: { columnId: target.id, sortOrder: await this.nextOrder(target.id) },
      });
    }
  }

  // ---- tasks --------------------------------------------------------------

  /** Open tasks, soonest due first. The board and Today are richer views of the same rows. */
  list(userId: string) {
    return this.prisma.task.findMany({
      where: { userId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 100,
    });
  }

  async get(userId: string, id: string) {
    const task = await this.prisma.task.findFirst({ where: { id, userId }, include: TASK_INCLUDE });
    if (!task) throw new NotFoundError('That task');
    return presentTask(task);
  }

  async create(userId: string, input: TaskInput) {
    await this.assertLinks(userId, input);
    const board = await this.ensureBoard(userId);

    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    const column = await this.resolveColumn(userId, board.columns, input.columnId, dueAt);
    const status = statusFor(column);

    const task = await this.prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          userId,
          title: input.title,
          description: input.description ?? null,
          category: input.category,
          priority: input.priority,
          estimateMinutes: input.estimateMinutes ?? null,
          dueAt,
          columnId: column.id,
          sortOrder: await this.nextOrder(column.id, tx),
          status,
          completedAt: status === 'DONE' ? new Date() : null,
          applicationId: input.applicationId ?? null,
          companyId: input.companyId ?? null,
          topicId: input.topicId ?? null,
        },
      });
      await this.setLabels(tx, userId, created.id, input.labelIds);
      return created;
    });
    return this.get(userId, task.id);
  }

  async update(userId: string, id: string, input: UpdateTaskInput) {
    const before = await this.prisma.task.findFirst({ where: { id, userId } });
    if (!before) throw new NotFoundError('That task');
    await this.assertLinks(userId, input);

    await this.prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description || null } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.estimateMinutes !== undefined
            ? { estimateMinutes: input.estimateMinutes }
            : {}),
          ...(input.dueAt !== undefined
            ? { dueAt: input.dueAt ? new Date(input.dueAt) : null }
            : {}),
          ...(input.applicationId !== undefined ? { applicationId: input.applicationId } : {}),
          ...(input.companyId !== undefined ? { companyId: input.companyId } : {}),
          ...(input.topicId !== undefined ? { topicId: input.topicId } : {}),
        },
      });
      if (input.labelIds) await this.setLabels(tx, userId, id, input.labelIds);
    });
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.ownership.assertOwned('task', id, userId, 'That task');
    await this.prisma.task.delete({ where: { id } });
  }

  /**
   * Drops a card (FR-053). The client says which cards it landed between; the
   * server works out the position from the stored ones, so a stale board cannot
   * write an order that collides. When repeated drops into one gap have squeezed
   * the floats together, the column is renumbered first.
   */
  async move(userId: string, id: string, input: MoveTaskInput) {
    const task = await this.prisma.task.findFirst({ where: { id, userId } });
    if (!task) throw new NotFoundError('That task');
    const column = await this.findColumn(userId, input.columnId);

    const sortOrder = await this.positionIn(column.id, id, input.beforeId, input.afterId);
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, task, column, sortOrder);
    });
    return this.get(userId, id);
  }

  /** Ticks a task off, or reopens it. Done goes to the top of the Done column. */
  async complete(userId: string, id: string, done: boolean) {
    const task = await this.prisma.task.findFirst({ where: { id, userId } });
    if (!task) throw new NotFoundError('That task');
    const board = await this.ensureBoard(userId);

    const target = done
      ? board.columns.find((c) => c.isDoneColumn)
      : // Reopened: back where it is most likely wanted, today's column if there is one.
        (board.columns.find((c) => c.isTodayColumn) ?? board.columns.find((c) => !c.isDoneColumn));
    if (!target) throw new ValidationError('Mark one of your columns as Done first.');
    if (task.columnId === target.id && (task.status === 'DONE') === done)
      return this.get(userId, id);

    const sortOrder = await this.positionIn(target.id, id, undefined, undefined, true);
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, task, target, sortOrder);
    });
    return this.get(userId, id);
  }

  /**
   * Moves a task into a column and brings its status, completion time and study
   * record into line with that column. One path for a drag, a tick and a column
   * being redefined, so they cannot disagree.
   */
  private async transition(
    tx: Prisma.TransactionClient,
    task: {
      id: string;
      userId: string;
      status: string;
      completedAt: Date | null;
      category: string;
      topicId: string | null;
      estimateMinutes: number | null;
    },
    column: { id: string; name: string; isDoneColumn: boolean },
    sortOrder: number,
  ): Promise<void> {
    const status = statusFor(column);
    const nowDone = status === 'DONE';
    const wasDone = task.status === 'DONE';
    const completedAt = nowDone ? (wasDone ? (task.completedAt ?? new Date()) : new Date()) : null;

    await tx.task.update({
      where: { id: task.id },
      data: { columnId: column.id, sortOrder, status, completedAt },
    });

    if (nowDone && !wasDone) {
      await this.recordStudyFor(tx, task, completedAt as Date);
    } else if (!nowDone && wasDone && task.completedAt) {
      // Reopened: the time it was credited with no longer counts.
      await tx.studySession.deleteMany({
        where: { userId: task.userId, taskId: task.id, endedAt: task.completedAt },
      });
    }
  }

  /** FR-054: finishing a piece of preparation records the study time it stood for. */
  private async recordStudyFor(
    tx: Prisma.TransactionClient,
    task: {
      id: string;
      userId: string;
      category: string;
      topicId: string | null;
      estimateMinutes: number | null;
    },
    completedAt: Date,
  ): Promise<void> {
    if (!(task.category === 'PREPARATION' || task.topicId) || !task.estimateMinutes) return;
    await tx.studySession.create({
      data: {
        userId: task.userId,
        taskId: task.id,
        topicId: task.topicId,
        minutes: task.estimateMinutes,
        startedAt: new Date(completedAt.getTime() - task.estimateMinutes * 60_000),
        endedAt: completedAt,
      },
    });
  }

  // ---- today ----------------------------------------------------------------

  /**
   * The daily view (FR-052, UI §24): what is due today, what is overdue, what is
   * in the Today column, and what was finished today, grouped by how much it
   * matters. The day is the student's, in their time zone.
   */
  async today(userId: string, query: TodayQuery, now: Date = new Date()) {
    await this.ensureBoard(userId);
    const day = dayBounds(now, query.tz);

    const candidates = await this.prisma.task.findMany({
      where: {
        userId,
        OR: [
          { status: { in: ['OPEN', 'IN_PROGRESS'] }, dueAt: { lt: day.end } },
          { status: { in: ['OPEN', 'IN_PROGRESS'] }, column: { isTodayColumn: true } },
          { status: 'DONE', completedAt: { gte: day.start, lt: day.end } },
        ],
      },
      include: TASK_INCLUDE,
      orderBy: [{ sortOrder: 'asc' }],
    });

    const todays = candidates.filter((t) =>
      belongsToToday(
        {
          id: t.id,
          status: t.status,
          priority: t.priority,
          dueAt: t.dueAt,
          completedAt: t.completedAt,
          inTodayColumn: t.column?.isTodayColumn ?? false,
        },
        day,
      ),
    );

    const rank = (t: TaskRow): number => (t.status === 'DONE' ? 2 : isOverdue(t, day) ? 0 : 1);
    const groups = Object.fromEntries(
      PRIORITY_ORDER.map((priority) => [
        priority,
        todays
          .filter((t) => t.priority === priority)
          .sort(
            (a, b) =>
              rank(a) - rank(b) ||
              (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity) ||
              a.sortOrder - b.sortOrder,
          )
          .map((t) => ({ ...presentTask(t), overdue: isOverdue(t, day) })),
      ]),
    );

    return {
      date: day.key,
      progress: todayProgress(todays),
      overdue: todays.filter((t) => isOverdue(t, day)).length,
      groups,
    };
  }

  // ---- columns --------------------------------------------------------------

  async addColumn(userId: string, input: ColumnInput) {
    const board = await this.ensureBoard(userId);
    const last = board.columns.at(-1);
    try {
      await this.prisma.boardColumn.create({
        data: {
          boardId: board.id,
          name: input.name,
          wipLimit: input.wipLimit ?? null,
          sortOrder: (last?.sortOrder ?? -1) + 1,
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictError('You already have a column with that name.');
      }
      throw error;
    }
    return this.board(userId);
  }

  async updateColumn(userId: string, id: string, input: UpdateColumnInput) {
    const column = await this.findColumn(userId, id);
    try {
      await this.prisma.$transaction(async (tx) => {
        // Only one column is Done, and only one is Today: choosing a new one clears the old.
        if (input.isDoneColumn) {
          await tx.boardColumn.updateMany({
            where: { boardId: column.boardId, id: { not: id } },
            data: { isDoneColumn: false },
          });
        }
        if (input.isTodayColumn) {
          await tx.boardColumn.updateMany({
            where: { boardId: column.boardId, id: { not: id } },
            data: { isTodayColumn: false },
          });
        }
        await tx.boardColumn.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.wipLimit !== undefined ? { wipLimit: input.wipLimit } : {}),
            ...(input.isDoneColumn !== undefined ? { isDoneColumn: input.isDoneColumn } : {}),
            ...(input.isTodayColumn !== undefined ? { isTodayColumn: input.isTodayColumn } : {}),
          },
        });

        // Redefining what Done means brings the cards already there into line.
        const nowDone = input.isDoneColumn ?? column.isDoneColumn;
        if (input.isDoneColumn !== undefined) {
          const cards = await tx.task.findMany({ where: { columnId: id } });
          for (const card of cards) {
            await this.transition(
              tx,
              card,
              { id, name: input.name ?? column.name, isDoneColumn: nowDone },
              card.sortOrder,
            );
          }
          if (input.isDoneColumn) {
            // The previous Done column's cards are no longer finished.
            const others = await tx.boardColumn.findMany({
              where: { boardId: column.boardId, id: { not: id } },
            });
            for (const other of others) {
              for (const card of await tx.task.findMany({
                where: { columnId: other.id, status: 'DONE' },
              })) {
                await this.transition(tx, card, other, card.sortOrder);
              }
            }
          }
        }
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictError('You already have a column with that name.');
      }
      throw error;
    }
    return this.board(userId);
  }

  async removeColumn(userId: string, id: string) {
    const column = await this.findColumn(userId, id);
    const siblings = await this.prisma.boardColumn.findMany({
      where: { boardId: column.boardId, id: { not: id } },
      orderBy: { sortOrder: 'asc' },
    });
    const target = siblings[0];
    if (!target) throw new ValidationError('A board needs at least one column.');

    await this.prisma.$transaction(async (tx) => {
      // The cards are kept: they move to the first remaining column, at the end.
      const cards = await tx.task.findMany({
        where: { columnId: id },
        orderBy: { sortOrder: 'asc' },
      });
      let order = await this.nextOrder(target.id, tx);
      for (const card of cards) {
        await this.transition(tx, card, target, order);
        order += ORDER_STEP;
      }
      await tx.boardColumn.delete({ where: { id } });
    });
    return this.board(userId);
  }

  async reorderColumns(userId: string, ids: string[]) {
    const board = await this.ensureBoard(userId);
    const existing = board.columns.map((c) => c.id).sort();
    if (existing.length !== ids.length || [...ids].sort().some((id, i) => id !== existing[i])) {
      throw new ValidationError('That is not the same set of columns. Refresh and try again.');
    }
    await this.prisma.$transaction(
      ids.map((id, index) =>
        this.prisma.boardColumn.update({ where: { id }, data: { sortOrder: index } }),
      ),
    );
    return this.board(userId);
  }

  // ---- labels ---------------------------------------------------------------

  listLabels(userId: string) {
    return this.prisma.taskLabel.findMany({ where: { userId }, orderBy: { name: 'asc' } });
  }

  async createLabel(userId: string, input: LabelInput) {
    try {
      return await this.prisma.taskLabel.create({
        data: { userId, name: input.name, tone: input.tone },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictError('You already have a label with that name.');
      }
      throw error;
    }
  }

  async removeLabel(userId: string, id: string): Promise<void> {
    await this.ownership.assertOwned('taskLabel', id, userId, 'That label');
    await this.prisma.taskLabel.delete({ where: { id } });
  }

  // ---- study sessions and topics -----------------------------------------------

  /** FR-054: time studied, recorded for analytics. */
  async logSession(userId: string, input: StudySessionInput) {
    if (input.taskId) await this.ownership.assertOwned('task', input.taskId, userId, 'That task');
    const endedAt = new Date();
    const startedAt = input.startedAt
      ? new Date(input.startedAt)
      : new Date(endedAt.getTime() - input.minutes * 60_000);
    return this.prisma.studySession.create({
      data: {
        userId,
        minutes: input.minutes,
        startedAt,
        endedAt: new Date(startedAt.getTime() + input.minutes * 60_000),
        notes: input.notes ?? null,
        taskId: input.taskId ?? null,
        topicId: input.topicId ?? null,
      },
    });
  }

  listSessions(userId: string, days = 28) {
    return this.prisma.studySession.findMany({
      where: { userId, startedAt: { gte: new Date(Date.now() - days * 86_400_000) } },
      orderBy: { startedAt: 'desc' },
      take: 500,
    });
  }

  /** The shared topic catalogue, for linking a task to what it is about (FR-051). */
  topics() {
    return this.prisma.topic.findMany({
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, name: true, category: true },
    });
  }

  // ---- internals --------------------------------------------------------------

  private async assertLinks(
    userId: string,
    input: {
      applicationId?: string | null;
      companyId?: string | null;
      topicId?: string | null;
      labelIds?: string[];
    },
  ) {
    if (input.applicationId)
      await this.ownership.assertOwned(
        'application',
        input.applicationId,
        userId,
        'That application',
      );
    if (input.companyId)
      await this.ownership.assertOwned('company', input.companyId, userId, 'That company');
    if (input.labelIds?.length)
      await this.ownership.assertAllOwned('taskLabel', input.labelIds, userId, 'That label');
    if (input.topicId) {
      const topic = await this.prisma.topic.findUnique({
        where: { id: input.topicId },
        select: { id: true },
      });
      if (!topic) throw new NotFoundError('That topic');
    }
  }

  private async setLabels(
    tx: Prisma.TransactionClient,
    userId: string,
    taskId: string,
    labelIds: string[],
  ) {
    await this.ownership.assertAllOwned('taskLabel', labelIds, userId, 'That label');
    await tx.taskLabelAssignment.deleteMany({ where: { taskId } });
    if (labelIds.length > 0) {
      await tx.taskLabelAssignment.createMany({
        data: [...new Set(labelIds)].map((labelId) => ({ taskId, labelId })),
      });
    }
  }

  /** A column on this student's board: reached through the board, so it is theirs. */
  private async findColumn(userId: string, id: string) {
    const column = await this.prisma.boardColumn.findFirst({ where: { id, board: { userId } } });
    if (!column) throw new NotFoundError('That column');
    return column;
  }

  private async resolveColumn(
    userId: string,
    columns: { id: string; name: string; isDoneColumn: boolean; isTodayColumn: boolean }[],
    requested: string | undefined,
    dueAt: Date | null,
  ) {
    if (requested) return this.findColumn(userId, requested);
    const today = columns.find((c) => c.isTodayColumn);
    const dueToday = dueAt !== null && dueAt < dayBounds(new Date()).end;
    const chosen = dueToday && today ? today : columns.find((c) => !c.isDoneColumn);
    if (!chosen) throw new ValidationError('Add a column to your board first.');
    return chosen;
  }

  private async nextOrder(
    columnId: string,
    db: Pick<PrismaService, 'task'> = this.prisma,
  ): Promise<number> {
    const last = await db.task.findFirst({
      where: { columnId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    return (last?.sortOrder ?? -ORDER_STEP) + ORDER_STEP;
  }

  /**
   * Where a card goes in a column. With neighbours it sits between them; with
   * neither it goes to the end, or the top when `top` is set (a freshly ticked
   * task). Renumbers the column first if the gap has collapsed.
   */
  private async positionIn(
    columnId: string,
    movingId: string,
    beforeId?: string,
    afterId?: string,
    top = false,
  ): Promise<number> {
    const cards = await this.prisma.task.findMany({
      where: { columnId, id: { not: movingId } },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, sortOrder: true },
    });
    const indexOf = (id?: string) => (id ? cards.findIndex((c) => c.id === id) : -1);

    let beforeIdx = indexOf(beforeId);
    let afterIdx = indexOf(afterId);
    if (beforeIdx === -1 && afterIdx === -1) {
      return top
        ? orderBetween(null, cards[0]?.sortOrder)
        : orderBetween(cards.at(-1)?.sortOrder, null);
    }
    // One neighbour given: the other is whatever is actually next to it now.
    if (beforeIdx !== -1 && afterIdx === -1)
      afterIdx = beforeIdx + 1 < cards.length ? beforeIdx + 1 : -1;
    if (afterIdx !== -1 && beforeIdx === -1) beforeIdx = afterIdx - 1;

    let before = beforeIdx >= 0 ? (cards[beforeIdx]?.sortOrder ?? null) : null;
    let after = afterIdx >= 0 ? (cards[afterIdx]?.sortOrder ?? null) : null;

    if (before !== null && after !== null && needsRebalance(before, after)) {
      const fresh = rebalancedOrders(cards.length);
      await this.prisma.$transaction(
        cards.map((c, i) =>
          this.prisma.task.update({ where: { id: c.id }, data: { sortOrder: fresh[i] as number } }),
        ),
      );
      before = fresh[beforeIdx] ?? null;
      after = fresh[afterIdx] ?? null;
    }
    return orderBetween(before, after);
  }
}

/** A task's status follows its column (see the class note). */
function statusFor(column: {
  name: string;
  isDoneColumn: boolean;
}): 'OPEN' | 'IN_PROGRESS' | 'DONE' {
  if (column.isDoneColumn) return 'DONE';
  return column.name.trim().toLowerCase() === 'in progress' ? 'IN_PROGRESS' : 'OPEN';
}

/** The shape the screens use: labels flattened, nothing internal exposed. */
function presentTask(task: TaskRow) {
  const { labels, ...rest } = task;
  return {
    ...rest,
    labels: labels.map((l) => ({ id: l.label.id, name: l.label.name, tone: l.label.tone })),
  };
}
