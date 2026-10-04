import {
  campusStats,
  cohortFor,
  computeMetrics,
  milestones,
  resolvePeriod,
  type AnalyticsApplication,
  type AnalyticsData,
  type AnalyticsDrive,
  type AnalyticsFilters,
  type Rate,
} from '@coldprep/shared';
import type { PrismaClient } from '../generated/prisma';

/**
 * Reads what analytics needs, and writes the nightly projections (SRS §3.4).
 *
 * Shared by the API (live figures) and the worker (snapshots), which is why it
 * lives here: both need the same loader, and a figure that differed between the
 * page and the snapshot of it would be worse than either being wrong.
 *
 * The calculations themselves are pure functions in `@coldprep/shared`; this file
 * only loads rows into the shape they take, and stores their output.
 */
export interface LoadedAnalytics extends AnalyticsData {
  /** The earliest recorded activity, to anchor "all time". */
  readonly earliest: Date | null;
  /** Companies the student has applied to, for the filter. */
  readonly companies: readonly { id: string; name: string }[];
}

export async function loadAnalyticsData(
  prisma: PrismaClient,
  userId: string,
): Promise<LoadedAnalytics> {
  const [applications, drives, sessions, tasks] = await Promise.all([
    // Archived applications are included: archiving hides one from lists, it does not
    // un-happen it, so it must not change the student's rates (D-046).
    prisma.application.findMany({
      where: { userId },
      select: {
        id: true,
        channel: true,
        stage: true,
        opportunity: {
          select: { title: true, type: true, companyId: true, company: { select: { name: true } } },
        },
        events: {
          select: { id: true, type: true, toStage: true, occurredAt: true, correctsEventId: true },
        },
      },
    }),
    prisma.campusDrive.findMany({
      where: { userId },
      select: {
        companyId: true,
        driveDate: true,
        processStages: { select: { kind: true, outcome: true } },
        campusEvents: { select: { type: true, attendance: true, startsAt: true } },
        opportunity: {
          select: {
            title: true,
            applications: {
              select: {
                events: {
                  select: {
                    id: true,
                    type: true,
                    toStage: true,
                    occurredAt: true,
                    correctsEventId: true,
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.studySession.findMany({
      where: { userId },
      select: { startedAt: true, minutes: true },
      orderBy: { startedAt: 'desc' },
      take: 5000,
    }),
    prisma.task.findMany({
      where: { userId, status: 'DONE', completedAt: { not: null } },
      select: { completedAt: true, category: true },
      orderBy: { completedAt: 'desc' },
      take: 5000,
    }),
  ]);

  const apps: AnalyticsApplication[] = applications.map((a) => ({
    id: a.id,
    channel: a.channel,
    companyId: a.opportunity.companyId,
    companyName: a.opportunity.company.name,
    title: a.opportunity.title,
    type: a.opportunity.type,
    stage: a.stage,
    events: a.events,
  }));

  const driveRows: AnalyticsDrive[] = drives.map((d) => ({
    companyId: d.companyId,
    title: d.opportunity.title,
    driveDate: d.driveDate,
    stages: d.processStages,
    events: d.campusEvents,
    applicationEvents: d.opportunity.applications.flatMap((a) => a.events),
  }));

  let earliest: Date | null = null;
  for (const a of apps) {
    for (const e of a.events) if (!earliest || e.occurredAt < earliest) earliest = e.occurredAt;
  }

  const companies = [...new Map(apps.map((a) => [a.companyId, a.companyName])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    applications: apps,
    drives: driveRows,
    studySessions: sessions,
    tasksCompleted: tasks.flatMap((t) =>
      t.completedAt ? [{ completedAt: t.completedAt, category: t.category }] : [],
    ),
    earliest,
    companies,
  };
}

/**
 * Rebuilds a student's `FunnelEvent` rows from their application history.
 *
 * `FunnelEvent` is a projection, not a source of truth: live figures read the
 * events directly (D-025) and this log is derived from them, so it can be thrown
 * away and rebuilt at any time and a correction can never leave it wrong. It is
 * what a long-range trend query reads instead of walking every application.
 */
export async function rebuildFunnelEvents(prisma: PrismaClient, userId: string): Promise<number> {
  const { applications } = await loadAnalyticsData(prisma, userId);

  const rows: {
    userId: string;
    applicationId: string;
    channel: AnalyticsApplication['channel'];
    type:
      | 'APPLICATION_CREATED'
      | 'OUTREACH_SENT'
      | 'RESPONSE_RECEIVED'
      | 'INTERVIEW_REACHED'
      | 'OFFER_RECEIVED'
      | 'REJECTED';
    occurredAt: Date;
  }[] = [];

  for (const app of applications) {
    const m = milestones(app.events);
    const superseded = new Set(app.events.map((e) => e.correctsEventId).filter(Boolean));
    const inForce = app.events.filter((e) => !superseded.has(e.id));
    const times = (type: (typeof rows)[number]['type'], at: Date | null) => {
      if (at)
        rows.push({ userId, applicationId: app.id, channel: app.channel, type, occurredAt: at });
    };

    const first = inForce.reduce<Date | null>(
      (best, e) => (!best || e.occurredAt < best ? e.occurredAt : best),
      null,
    );
    const contacted = inForce
      .filter((e) => e.toStage === 'CONTACTED')
      .reduce<Date | null>((best, e) => (!best || e.occurredAt < best ? e.occurredAt : best), null);
    const rejected = inForce
      .filter((e) => e.toStage === 'REJECTED')
      .reduce<Date | null>((best, e) => (!best || e.occurredAt < best ? e.occurredAt : best), null);

    times('APPLICATION_CREATED', first);
    times('OUTREACH_SENT', contacted);
    times('RESPONSE_RECEIVED', m.responded);
    times('INTERVIEW_REACHED', m.interview);
    times('OFFER_RECEIVED', m.offer);
    times('REJECTED', rejected);
  }

  await prisma.$transaction([
    prisma.funnelEvent.deleteMany({ where: { userId } }),
    prisma.funnelEvent.createMany({ data: rows }),
  ]);
  return rows.length;
}

/**
 * Stores the headline figures for the last 30 days (`MetricSnapshot`), overall and
 * for each channel, so a trend of those figures over time can be drawn without
 * recomputing history. Replaces the snapshot for the same window, so running it
 * twice leaves one set of rows.
 */
export async function writeMetricSnapshots(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const data = await loadAnalyticsData(prisma, userId);
  const period = resolvePeriod('30d', now);
  const rows: {
    userId: string;
    metric: string;
    periodStart: Date;
    periodEnd: Date;
    value: number;
    numerator: number | null;
    denominator: number | null;
    provenance: 'DERIVED';
    dimensions: Record<string, string>;
  }[] = [];

  const add = (metric: string, r: Rate | number, dims: Record<string, string>) => {
    const isRate = typeof r !== 'number';
    rows.push({
      userId,
      metric,
      periodStart: period.from,
      periodEnd: period.to,
      value: isRate ? (r.value ?? 0) : r,
      numerator: isRate ? r.numerator : null,
      denominator: isRate ? r.denominator : null,
      provenance: 'DERIVED',
      dimensions: dims,
    });
  };

  for (const channel of ['ALL', 'ON_CAMPUS', 'OFF_CAMPUS'] as const) {
    const filters: AnalyticsFilters = { channel };
    const m = computeMetrics(cohortFor(data.applications, filters, period));
    const dims: Record<string, string> = channel === 'ALL' ? {} : { channel };
    add('applications', m.applied, dims);
    add('response_rate', m.responseRate, dims);
    add('interview_rate', m.interviewRate, dims);
    add('offer_rate', m.offerRate, dims);
  }
  const oa = campusStats(data.drives, { channel: 'ALL' }, period);
  add('oa_participation_rate', oa.participation, { channel: 'ON_CAMPUS' });
  add('oa_clearance_rate', oa.clearance, { channel: 'ON_CAMPUS' });

  await prisma.$transaction([
    prisma.metricSnapshot.deleteMany({
      where: { userId, periodStart: period.from, periodEnd: period.to },
    }),
    prisma.metricSnapshot.createMany({ data: rows }),
  ]);
  return rows.length;
}
