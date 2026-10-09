import { Injectable } from '@nestjs/common';
import {
  READINESS_UPCOMING_DAYS,
  adaptTopics,
  becauseOf,
  missingForWeaknesses,
  DEFAULT_TARGET_MINUTES,
  ROUND_LABELS,
  TOPIC_CATEGORY_LABELS,
  categoryProgress,
  daysAway,
  defaultChecklist,
  groupProgress,
  mergeTopics,
  priorities,
  roundKindFor,
  templateTopics,
  topicProgress,
  type AddPlanTopicInput,
  type AdaptiveWeakness,
  type AdoptTopicsInput,
  type CatalogueEntry,
  type ChecklistItemInput,
  type CreatePlanInput,
  type LogStudyInput,
  type PlansForQuery,
  type RoundKind,
  type TopicCategory,
  type TopicStudy,
  type UpdateChecklistItemInput,
  type UpdatePlanInput,
  type UpdateTopicProgressInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';

const DAY = 86_400_000;
/** How far ahead an interview or assessment is "upcoming" on the hub. */
const UPCOMING_DAYS = 30;
/** Study with no plan behind it still shows what is done, for the last month. */
const FREE_STUDY_DAYS = 30;

const planInclude = {
  company: { select: { id: true, name: true } },
  application: {
    select: {
      id: true,
      stage: true,
      opportunity: { select: { title: true, company: { select: { id: true, name: true } } } },
    },
  },
  topicProgress: {
    include: {
      topic: { select: { id: true, name: true, slug: true, category: true, sortOrder: true } },
    },
  },
  checklist: { orderBy: { sortOrder: 'asc' as const } },
} as const;

type PlanRow = Awaited<ReturnType<PreparationService['loadPlanRow']>>;

/**
 * Preparation plans and topic progress (FR-060, FR-061, UI 16, 21, 26).
 *
 * Progress is derived, never typed in: a topic's progress is the study time logged on it
 * since the plan began, against a target the student can change. Finishing a preparation task
 * already logs a study session (FR-054), so tasks count without anything extra. The columns on
 * `TopicProgress` are a cache of that, refreshed when the plan is read; no screen reads them.
 * The user id always comes from the session (NFR-007).
 */
@Injectable()
export class PreparationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
  ) {}

  // ---- the catalogue ---------------------------------------------------------------------

  async catalogue() {
    const topics = await this.prisma.topic.findMany({
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, slug: true, name: true, category: true },
    });
    return topics.map((t) => ({ ...t, categoryLabel: TOPIC_CATEGORY_LABELS[t.category] }));
  }

  // ---- reading a plan ------------------------------------------------------------------------

  private loadPlanRow(userId: string, id: string) {
    return this.prisma.preparationPlan.findFirst({ where: { id, userId }, include: planInclude });
  }

  private async mustLoad(userId: string, id: string) {
    const plan = await this.loadPlanRow(userId, id);
    if (!plan) throw new NotFoundError('That plan');
    return plan;
  }

  /** Study time since the plan began, by topic. */
  private async studyByTopic(
    userId: string,
    topicIds: string[],
    since: Date,
  ): Promise<Map<string, { minutes: number; last: Date | null }>> {
    if (topicIds.length === 0) return new Map();
    const rows = await this.prisma.studySession.groupBy({
      by: ['topicId'],
      where: { userId, topicId: { in: topicIds }, endedAt: { gte: since } },
      _sum: { minutes: true },
      _max: { endedAt: true },
    });
    return new Map(
      rows.flatMap((r) =>
        r.topicId
          ? [[r.topicId, { minutes: r._sum.minutes ?? 0, last: r._max.endedAt }] as const]
          : [],
      ),
    );
  }

  /** The plan's topics with what has been studied, ready to show. */
  private async topicsOf(userId: string, plan: NonNullable<PlanRow>) {
    const study = await this.studyByTopic(
      userId,
      plan.topicProgress.map((t) => t.topicId),
      plan.createdAt,
    );
    return plan.topicProgress
      .map((p) => {
        const logged = study.get(p.topicId)?.minutes ?? 0;
        const target = p.targetMinutes ?? DEFAULT_TARGET_MINUTES[p.topic.category];
        return {
          progressId: p.id,
          topicId: p.topicId,
          name: p.topic.name,
          category: p.topic.category,
          categoryLabel: TOPIC_CATEGORY_LABELS[p.topic.category],
          sortOrder: p.topic.sortOrder,
          confidence: p.confidence,
          targetMinutes: target,
          loggedMinutes: logged,
          progress: topicProgress(logged, target),
          lastStudiedAt: study.get(p.topicId)?.last ?? null,
          cached: { progress: p.progress, loggedMinutes: p.loggedMinutes },
        };
      })
      .sort(
        (a, b) =>
          a.category.localeCompare(b.category) ||
          a.sortOrder - b.sortOrder ||
          a.name.localeCompare(b.name),
      );
  }

  /** Keeps the cached columns in step with what was worked out. Only rows that differ are written. */
  private async refreshCache(
    topics: {
      progressId: string;
      progress: number;
      loggedMinutes: number;
      lastStudiedAt: Date | null;
      cached: { progress: number; loggedMinutes: number };
    }[],
  ) {
    const stale = topics.filter(
      (t) => t.cached.progress !== t.progress || t.cached.loggedMinutes !== t.loggedMinutes,
    );
    await Promise.all(
      stale.map((t) =>
        this.prisma.topicProgress.update({
          where: { id: t.progressId },
          data: {
            progress: t.progress,
            loggedMinutes: t.loggedMinutes,
            ...(t.lastStudiedAt ? { lastStudiedAt: t.lastStudiedAt } : {}),
          },
        }),
      ),
    );
  }

  private shape(
    plan: NonNullable<PlanRow>,
    topics: Awaited<ReturnType<PreparationService['topicsOf']>>,
  ) {
    const study: TopicStudy[] = topics.map((t) => ({
      topicId: t.topicId,
      category: t.category,
      loggedMinutes: t.loggedMinutes,
      targetMinutes: t.targetMinutes,
    }));
    const company = plan.company ?? plan.application?.opportunity.company ?? null;
    return {
      id: plan.id,
      title: plan.title,
      status: plan.status,
      targetDate: plan.targetDate,
      roleFocus: plan.roleFocus,
      notes: plan.notes,
      isAiSuggested: plan.isAiSuggested,
      isDemo: plan.isDemo,
      createdAt: plan.createdAt,
      company,
      application: plan.application
        ? {
            id: plan.application.id,
            title: plan.application.opportunity.title,
            stage: plan.application.stage,
          }
        : null,
      progress: groupProgress(study),
      categories: categoryProgress(study),
      topics,
      checklist: plan.checklist,
    };
  }

  async get(userId: string, id: string) {
    const plan = await this.mustLoad(userId, id);
    const topics = await this.topicsOf(userId, plan);
    await this.refreshCache(topics);
    const recent = await this.prisma.studySession.findMany({
      where: {
        userId,
        endedAt: { gte: plan.createdAt },
        topicId: { in: plan.topicProgress.map((t) => t.topicId) },
      },
      orderBy: { endedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        minutes: true,
        startedAt: true,
        endedAt: true,
        notes: true,
        topic: { select: { name: true } },
      },
    });
    const [weaknesses, catalogue] = await Promise.all([
      this.weaknessesFor(userId),
      this.catalogueEntries(),
    ]);
    const shaped = this.shape(plan, topics);
    return {
      ...shaped,
      // FR-064: which recorded weakness each topic is here for, worked out now so a weakness
      // marked resolved stops being given as a reason.
      topics: shaped.topics.map((t) => ({
        ...t,
        because: becauseOf(t.topicId, weaknesses, catalogue),
      })),
      // What the weaknesses are about that this plan does not have, to accept or ignore (FR-065).
      adaptation: missingForWeaknesses({
        have: plan.topicProgress.map((t) => t.topicId),
        catalogue,
        weaknesses,
      }).map((m) => ({
        topicId: m.topic.id,
        name: m.topic.name,
        category: m.topic.category,
        categoryLabel: TOPIC_CATEGORY_LABELS[m.topic.category],
        targetMinutes: m.targetMinutes,
        because: m.because,
      })),
      recentSessions: recent.map((s) => ({
        id: s.id,
        minutes: s.minutes,
        at: s.endedAt ?? s.startedAt,
        notes: s.notes,
        topic: s.topic?.name ?? null,
      })),
    };
  }

  /** Plans for a company or an application, for their own pages (UI 16, UI 21). */
  async plansFor(userId: string, query: PlansForQuery) {
    const links: ({ applicationId: string } | { companyId: string })[] = [];
    let companyId = query.companyId;
    if (query.applicationId) {
      await this.ownership.assertOwned(
        'application',
        query.applicationId,
        userId,
        'That application',
      );
      links.push({ applicationId: query.applicationId });
      const app = await this.prisma.application.findFirst({
        where: { id: query.applicationId, userId },
        select: { opportunity: { select: { companyId: true } } },
      });
      companyId ??= app?.opportunity.companyId;
    }
    if (companyId) {
      await this.ownership.assertOwned('company', companyId, userId, 'That company');
      links.push({ companyId });
    }
    const plans = await this.prisma.preparationPlan.findMany({
      where: { userId, status: { not: 'ARCHIVED' }, OR: links },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: planInclude,
    });
    return Promise.all(
      plans.map(async (p) => {
        const topics = await this.topicsOf(userId, p);
        await this.refreshCache(topics);
        return this.shape(p, topics);
      }),
    );
  }

  // ---- the hub (UI 26) ------------------------------------------------------------------------

  async overview(userId: string) {
    const plans = await this.prisma.preparationPlan.findMany({
      where: { userId, status: { not: 'ARCHIVED' } },
      orderBy: [{ createdAt: 'desc' }],
      include: planInclude,
    });
    const shaped = await Promise.all(
      plans.map(async (p) => {
        const topics = await this.topicsOf(userId, p);
        await this.refreshCache(topics);
        return { plan: p, shaped: this.shape(p, topics), topics };
      }),
    );

    // Only plans being worked on count towards "overall": a finished or paused one is history.
    const active = shaped.filter((s) => s.plan.status === 'ACTIVE');
    const merged = mergeTopics(
      active.flatMap((s) =>
        s.topics.map((t) => ({
          topicId: t.topicId,
          category: t.category,
          loggedMinutes: t.loggedMinutes,
          targetMinutes: t.targetMinutes,
        })),
      ),
    );

    const week = await this.prisma.studySession.aggregate({
      where: { userId, endedAt: { gte: new Date(Date.now() - 7 * DAY) } },
      _sum: { minutes: true },
    });

    return {
      overall: groupProgress(merged),
      categories: categoryProgress(merged),
      weekMinutes: week._sum.minutes ?? 0,
      plans: shaped.map((s) => ({
        id: s.shaped.id,
        title: s.shaped.title,
        status: s.shaped.status,
        progress: s.shaped.progress,
        targetDate: s.shaped.targetDate,
        company: s.shaped.company,
        application: s.shaped.application,
        topics: s.shaped.topics.length,
        isDemo: s.shaped.isDemo,
      })),
      upcoming: await this.upcoming(userId, active),
    };
  }

  /** Interviews and assessments in the next month, with what to prepare first for each (UI 26). */
  private async upcoming(
    userId: string,
    active: {
      plan: NonNullable<PlanRow>;
      topics: Awaited<ReturnType<PreparationService['topicsOf']>>;
    }[],
  ) {
    const now = new Date();
    const events = await this.prisma.calendarEvent.findMany({
      where: {
        userId,
        category: { in: ['ONLINE_ASSESSMENT', 'INTERVIEW'] },
        startsAt: { gte: now, lte: new Date(now.getTime() + UPCOMING_DAYS * DAY) },
      },
      orderBy: { startsAt: 'asc' },
      take: 6,
      include: {
        application: {
          select: {
            id: true,
            stage: true,
            opportunity: { select: { title: true, company: { select: { id: true, name: true } } } },
          },
        },
      },
    });
    if (events.length === 0) return [];

    const catalogue = await this.prisma.topic.findMany({
      select: { id: true, category: true },
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
    });
    const free = await this.studyByTopic(
      userId,
      catalogue.map((t) => t.id),
      new Date(now.getTime() - FREE_STUDY_DAYS * DAY),
    );

    return events.map((e) => {
      const company = e.application?.opportunity.company ?? null;
      const round: RoundKind = roundKindFor(
        { category: e.category, stage: e.application?.stage ?? null },
        e.title,
      );
      const plan = active.find(
        (a) =>
          (e.applicationId && a.plan.applicationId === e.applicationId) ||
          (company &&
            (a.plan.companyId === company.id ||
              a.plan.application?.opportunity.company.id === company.id)),
      );
      const topics: TopicStudy[] = plan
        ? plan.topics.map((t) => ({
            topicId: t.topicId,
            category: t.category,
            loggedMinutes: t.loggedMinutes,
            targetMinutes: t.targetMinutes,
          }))
        : templateTopics(catalogue, round).map((t) => ({
            topicId: t.id,
            category: t.category as TopicCategory,
            loggedMinutes: free.get(t.id)?.minutes ?? 0,
            targetMinutes: DEFAULT_TARGET_MINUTES[t.category as TopicCategory],
          }));
      return {
        id: e.id,
        title: e.title,
        startsAt: e.startsAt,
        away: daysAway(e.startsAt, now),
        round,
        roundLabel: ROUND_LABELS[round],
        company,
        application: e.application
          ? { id: e.application.id, title: e.application.opportunity.title }
          : null,
        planId: plan?.plan.id ?? null,
        priorities: priorities(topics, round),
        progress: groupProgress(topics),
      };
    });
  }

  /** What Placement Readiness needs from preparation (UI 10): the overall figure and the next assessments. */
  async readinessInputs(userId: string, now: Date = new Date()) {
    const hub = await this.overview(userId);
    const horizon = now.getTime() + READINESS_UPCOMING_DAYS * DAY;
    return {
      preparation: hub.categories.length > 0 ? hub.overall : null,
      // An assessment with no plan has had nothing prepared for it, which counts as zero.
      upcoming: hub.upcoming
        .filter((u) => new Date(u.startsAt).getTime() <= horizon)
        .map((u) => ({ name: u.company?.name ?? u.title, progress: u.planId ? u.progress : 0 })),
    };
  }

  // ---- weaknesses (FR-064) -----------------------------------------------------------------------

  private async catalogueEntries(): Promise<CatalogueEntry[]> {
    return this.prisma.topic.findMany({
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, name: true, slug: true, category: true },
    });
  }

  /** The student's recorded weaknesses, as the rules read them. */
  async weaknessesFor(userId: string): Promise<AdaptiveWeakness[]> {
    const rows = await this.prisma.weakness.findMany({ where: { userId } });
    return rows.map((w) => ({
      id: w.id,
      label: w.label,
      severity: w.severity,
      occurrences: w.occurrences,
      lastSeenAt: w.lastSeenAt,
      topicId: w.topicId,
      resolved: w.resolvedAt !== null,
    }));
  }

  /** Adds topics the student accepted from the weaknesses suggestion, with their raised targets. */
  async adoptTopics(userId: string, id: string, input: AdoptTopicsInput) {
    const plan = await this.mustLoad(userId, id);
    const offered = missingForWeaknesses({
      have: plan.topicProgress.map((t) => t.topicId),
      catalogue: await this.catalogueEntries(),
      weaknesses: await this.weaknessesFor(userId),
      limit: 60,
    });
    const chosen = input.topicIds.map((topicId) => offered.find((o) => o.topic.id === topicId));
    if (chosen.some((c) => !c)) {
      throw new ValidationError('One of those topics is not suggested for this plan.');
    }
    await this.prisma.$transaction([
      ...chosen.map((c) =>
        this.prisma.topicProgress.create({
          data: {
            userId,
            planId: id,
            topicId: (c as NonNullable<typeof c>).topic.id,
            targetMinutes: (c as NonNullable<typeof c>).targetMinutes,
          },
        }),
      ),
      this.prisma.preparationPlan.update({ where: { id }, data: { isAiSuggested: true } }),
    ]);
    return this.get(userId, id);
  }

  // ---- making and changing plans -----------------------------------------------------------------

  async create(userId: string, input: CreatePlanInput) {
    let companyId = input.companyId ?? null;
    let companyName: string | null = null;
    let roleTitle: string | null = null;

    if (input.applicationId) {
      await this.ownership.assertOwned(
        'application',
        input.applicationId,
        userId,
        'That application',
      );
      const app = await this.prisma.application.findFirstOrThrow({
        where: { id: input.applicationId, userId },
        select: {
          opportunity: { select: { title: true, company: { select: { id: true, name: true } } } },
        },
      });
      companyId = app.opportunity.company.id;
      companyName = app.opportunity.company.name;
      roleTitle = app.opportunity.title;
    } else if (companyId) {
      await this.ownership.assertOwned('company', companyId, userId, 'That company');
      companyName = (
        await this.prisma.company.findFirstOrThrow({
          where: { id: companyId, userId },
          select: { name: true },
        })
      ).name;
    }

    const catalogue = await this.prisma.topic.findMany({
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, category: true, name: true, slug: true },
    });
    let chosen = templateTopics(catalogue, input.roundKind);
    if (input.topicIds) {
      const known = new Set(catalogue.map((t) => t.id));
      if (input.topicIds.some((t) => !known.has(t))) {
        throw new ValidationError('One of those topics does not exist.');
      }
      chosen = catalogue.filter((t) => input.topicIds?.includes(t.id));
    }
    if (chosen.length === 0) throw new ValidationError('Pick at least one topic to prepare.');

    // FR-064: unless the student picked the topics, what they have struggled with shapes the plan.
    // A topic a weakness is about gets a larger target; a topic the round does not usually cover
    // is added when a weakness is about it. Each is noted on the plan with the weakness behind it.
    const plans: { topicId: string; targetMinutes: number }[] = chosen.map((t) => ({
      topicId: t.id,
      targetMinutes: DEFAULT_TARGET_MINUTES[t.category as TopicCategory],
    }));
    let adapted = false;
    if (!input.topicIds && input.adapt) {
      const shaped = adaptTopics({
        template: chosen as CatalogueEntry[],
        catalogue: catalogue as CatalogueEntry[],
        weaknesses: await this.weaknessesFor(userId),
        round: input.roundKind,
      });
      adapted = shaped.adapted;
      if (adapted) {
        plans.length = 0;
        plans.push(
          ...shaped.topics.map((t) => ({ topicId: t.topicId, targetMinutes: t.targetMinutes })),
        );
      }
    }

    const title =
      input.title ??
      `${companyName ? `${companyName} — ` : ''}${ROUND_LABELS[input.roundKind].toLowerCase()} preparation`;
    const items = defaultChecklist(input.roundKind, companyName);

    const plan = await this.prisma.preparationPlan.create({
      data: {
        userId,
        title,
        applicationId: input.applicationId ?? null,
        companyId,
        targetDate: input.targetDate ? new Date(input.targetDate) : null,
        roleFocus: input.roleFocus ?? roleTitle,
        isAiSuggested: adapted,
        topicProgress: {
          create: plans.map((t) => ({
            userId,
            topicId: t.topicId,
            targetMinutes: t.targetMinutes,
          })),
        },
        checklist: { create: items.map((label, i) => ({ label, sortOrder: i })) },
      },
      select: { id: true },
    });
    return this.get(userId, plan.id);
  }

  async update(userId: string, id: string, input: UpdatePlanInput) {
    await this.mustLoad(userId, id);
    await this.prisma.preparationPlan.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.targetDate !== undefined
          ? { targetDate: input.targetDate ? new Date(input.targetDate) : null }
          : {}),
        ...(input.roleFocus !== undefined ? { roleFocus: input.roleFocus || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
      },
    });
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.mustLoad(userId, id);
    // The study time stays: it happened, and it counts for the topic whatever plan it was under.
    await this.prisma.preparationPlan.delete({ where: { id } });
  }

  async addTopic(userId: string, id: string, input: AddPlanTopicInput) {
    await this.mustLoad(userId, id);
    const topic = await this.prisma.topic.findUnique({
      where: { id: input.topicId },
      select: { id: true, category: true },
    });
    if (!topic) throw new ValidationError('That topic does not exist.');
    const have = await this.prisma.topicProgress.findFirst({
      where: { planId: id, topicId: topic.id },
    });
    if (have) throw new ConflictError('That topic is already in this plan.');
    await this.prisma.topicProgress.create({
      data: {
        userId,
        planId: id,
        topicId: topic.id,
        targetMinutes:
          input.targetMinutes ?? DEFAULT_TARGET_MINUTES[topic.category as TopicCategory],
      },
    });
    return this.get(userId, id);
  }

  private async ownedProgress(userId: string, progressId: string) {
    const row = await this.prisma.topicProgress.findFirst({
      where: { id: progressId, userId },
      select: { id: true, planId: true },
    });
    if (!row) throw new NotFoundError('That topic');
    return row;
  }

  async updateTopic(userId: string, progressId: string, input: UpdateTopicProgressInput) {
    const row = await this.ownedProgress(userId, progressId);
    await this.prisma.topicProgress.update({
      where: { id: progressId },
      data: {
        ...(input.targetMinutes !== undefined ? { targetMinutes: input.targetMinutes } : {}),
        ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
      },
    });
    return this.get(userId, row.planId);
  }

  async removeTopic(userId: string, progressId: string) {
    const row = await this.ownedProgress(userId, progressId);
    await this.prisma.topicProgress.delete({ where: { id: progressId } });
    return this.get(userId, row.planId);
  }

  // ---- study time ------------------------------------------------------------------------------------

  /** Time studied on one of the plan's topics. It is a study session like any other (FR-054). */
  async logStudy(userId: string, id: string, input: LogStudyInput) {
    const plan = await this.mustLoad(userId, id);
    if (!plan.topicProgress.some((t) => t.topicId === input.topicId)) {
      throw new ValidationError('That topic is not in this plan.');
    }
    const endedAt = new Date();
    await this.prisma.studySession.create({
      data: {
        userId,
        topicId: input.topicId,
        planId: id,
        minutes: input.minutes,
        startedAt: new Date(endedAt.getTime() - input.minutes * 60_000),
        endedAt,
        notes: input.notes ?? null,
      },
    });
    return this.get(userId, id);
  }

  // ---- the checklist (UI 16) -----------------------------------------------------------------------------

  async addChecklist(userId: string, id: string, input: ChecklistItemInput) {
    const plan = await this.mustLoad(userId, id);
    const last = plan.checklist.at(-1)?.sortOrder ?? -1;
    await this.prisma.preparationChecklistItem.create({
      data: { planId: id, label: input.label, sortOrder: last + 1 },
    });
    return this.get(userId, id);
  }

  private async ownedItem(userId: string, itemId: string) {
    const item = await this.prisma.preparationChecklistItem.findFirst({
      where: { id: itemId, plan: { userId } },
      select: { id: true, planId: true },
    });
    if (!item) throw new NotFoundError('That item');
    return item;
  }

  async updateChecklist(userId: string, itemId: string, input: UpdateChecklistItemInput) {
    const item = await this.ownedItem(userId, itemId);
    await this.prisma.preparationChecklistItem.update({
      where: { id: itemId },
      data: {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.isDone !== undefined
          ? { isDone: input.isDone, doneAt: input.isDone ? new Date() : null }
          : {}),
      },
    });
    return this.get(userId, item.planId);
  }

  async removeChecklist(userId: string, itemId: string) {
    const item = await this.ownedItem(userId, itemId);
    await this.prisma.preparationChecklistItem.delete({ where: { id: itemId } });
    return this.get(userId, item.planId);
  }
}
