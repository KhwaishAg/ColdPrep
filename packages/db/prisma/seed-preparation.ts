import type { PrismaClient } from '../generated/prisma';
import {
  DEFAULT_TARGET_MINUTES,
  defaultChecklist,
  adaptTopics,
  templateTopics,
  type AdaptiveWeakness,
  type CatalogueEntry,
  type RoundKind,
  type TopicCategory,
} from '@coldprep/shared';

/**
 * Demo preparation plans (step 5.1): three plans in different states, so the hub shows bars
 * that are neither empty nor full, the application and on-campus pages have a plan to show,
 * and the checklist has some ticked and some not. Progress is worked out from study time, so
 * this adds study sessions after each plan began rather than writing a percentage. Everything
 * is `isDemo`, so real data replaces it cleanly.
 */
const DAY = 86_400_000;

/** Minutes per category already studied since each plan began, as a share of the target. */
const PLANS: {
  round: RoundKind;
  startedDaysAgo: number;
  share: Partial<Record<TopicCategory, number>>;
  tick: number;
}[] = [
  {
    round: 'TECHNICAL',
    startedDaysAgo: 12,
    share: { DSA: 0.55, SQL: 0.8, OOP: 0.9, PROJECTS: 1 },
    tick: 3,
  },
  { round: 'OA', startedDaysAgo: 8, share: { DSA: 0.35, APTITUDE: 0.5, SQL: 0.3 }, tick: 1 },
  { round: 'HR', startedDaysAgo: 5, share: { BEHAVIOURAL: 0.7, PROJECTS: 0.4 }, tick: 2 },
];

export async function seedPreparation(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.preparationPlan.deleteMany({ where: { userId, isDemo: true } });
  await prisma.studySession.deleteMany({ where: { userId, isDemo: true, notes: 'demo-plan' } });

  const catalogue = await prisma.topic.findMany({
    select: { id: true, category: true, name: true, slug: true },
    orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
  });
  const applications = await prisma.application.findMany({
    where: { userId, isDemo: true, isArchived: false },
    orderBy: { createdAt: 'asc' },
    take: 6,
    select: {
      id: true,
      stage: true,
      opportunity: {
        select: { title: true, company: { select: { id: true, name: true } } },
      },
    },
  });

  const weaknesses: AdaptiveWeakness[] = (
    await prisma.weakness.findMany({ where: { userId } })
  ).map((w) => ({
    id: w.id,
    label: w.label,
    severity: w.severity,
    occurrences: w.occurrences,
    lastSeenAt: w.lastSeenAt,
    topicId: w.topicId,
    resolved: w.resolvedAt !== null,
  }));

  let made = 0;
  for (const [index, spec] of PLANS.entries()) {
    const application = applications[index];
    const createdAt = new Date(Date.now() - spec.startedDaysAgo * DAY);
    const company = application?.opportunity.company ?? null;
    const round = spec.round;
    // What the student has recorded shapes the plan, as it does for a real one (FR-064).
    const shaped = adaptTopics({
      template: templateTopics(catalogue, round) as CatalogueEntry[],
      catalogue: catalogue as CatalogueEntry[],
      weaknesses,
      round,
    });
    const topics = shaped.topics.map((t) => catalogue.find((c) => c.id === t.topicId)!);
    const targets = new Map(shaped.topics.map((t) => [t.topicId, t.targetMinutes]));
    const plan = await prisma.preparationPlan.create({
      data: {
        userId,
        title: company
          ? `${company.name} — ${spec.round === 'OA' ? 'online assessment' : spec.round === 'HR' ? 'HR interview' : 'technical interview'} preparation`
          : 'General placement preparation',
        status: 'ACTIVE',
        roleFocus: application?.opportunity.title ?? null,
        targetDate: new Date(Date.now() + (4 + index * 3) * DAY),
        applicationId: application?.id ?? null,
        companyId: company?.id ?? null,
        isDemo: true,
        isAiSuggested: shaped.adapted,
        createdAt,
        topicProgress: {
          create: topics.map((t) => ({
            userId,
            topicId: t.id,
            targetMinutes: targets.get(t.id) ?? DEFAULT_TARGET_MINUTES[t.category as TopicCategory],
          })),
        },
        checklist: {
          create: defaultChecklist(round, company?.name ?? null).map((label, i) => ({
            label,
            sortOrder: i,
            isDone: i < spec.tick,
            doneAt: i < spec.tick ? new Date(createdAt.getTime() + (i + 1) * DAY) : null,
          })),
        },
      },
    });

    // Study after the plan began, spread over the days since, on the topics it has.
    for (const [category, share] of Object.entries(spec.share) as [TopicCategory, number][]) {
      const inCategory = topics.filter((t) => t.category === category);
      const perTopic = Math.round(DEFAULT_TARGET_MINUTES[category] * share);
      for (const [i, topic] of inCategory.entries()) {
        // Earlier topics in a category get the time first, as a student would do them.
        const minutes = Math.max(0, perTopic - i * Math.round(perTopic * 0.4));
        if (minutes < 15) continue;
        const endedAt = new Date(Date.now() - (1 + ((i + index) % 4)) * DAY);
        await prisma.studySession.create({
          data: {
            userId,
            topicId: topic.id,
            planId: plan.id,
            minutes,
            startedAt: new Date(endedAt.getTime() - minutes * 60_000),
            endedAt,
            notes: 'demo-plan',
            isDemo: true,
          },
        });
      }
    }
    made += 1;
  }
  console.log(`  ${made} demo preparation plans`);
}
