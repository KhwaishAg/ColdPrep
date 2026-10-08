import { Injectable } from '@nestjs/common';
import { loadAnalyticsData, type PrismaClient } from '@coldprep/db';
import {
  activitySeries,
  breakdown,
  buildFunnel,
  campusStats,
  cohortFor,
  compareChannels,
  computeFunnel,
  computeInsights,
  computeMetrics,
  computeReadiness,
  preparationWeeks,
  resolvePeriod,
  type AnalyticsFilters,
  type AnalyticsQuery,
  furthestRank,
  isTerminal,
  rankOf,
  type ApplicationChannel,
  type StageEvent,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { JobsService } from '../jobs/jobs.service';

const DAY = 24 * 60 * 60 * 1000;

export interface AttentionItem {
  id: string;
  kind: 'stale' | 'event' | 'followups' | 'offer' | 'progress';
  tone: 'warning' | 'info' | 'success';
  title: string;
  href: string;
  /** For `event`, so the client can render a live countdown. */
  startsAt?: string;
}

/**
 * Dashboard and funnel numbers (FR-040, FR-042, FR-043, SRS §10).
 *
 * Everything is derived from `ApplicationEvent`, never from the cached stage, so
 * a dashboard count can be reconciled with the timeline it came from (§12.6,
 * NFR-015). The derivation itself lives in the shared package, where it is unit
 * tested; this service only loads data and shapes the response.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
    private readonly jobs: JobsService,
  ) {}

  /** The student's applications with the events needed to derive progress. */
  private async loadApplications(userId: string) {
    const rows = await this.prisma.application.findMany({
      where: { userId },
      select: {
        id: true,
        isArchived: true,
        channel: true,
        stage: true,
        lastActivityAt: true,
        opportunity: { select: { title: true, company: { select: { name: true } } } },
        events: {
          select: { id: true, type: true, toStage: true, occurredAt: true, correctsEventId: true },
        },
      },
    });

    return rows.map((row) => ({
      ...row,
      stageEvents: row.events as StageEvent[],
    }));
  }

  async funnel(userId: string, channel: ApplicationChannel | 'ALL') {
    const apps = await this.loadApplications(userId);
    return buildFunnel(
      apps.map((a) => ({ channel: a.channel, events: a.stageEvents })),
      channel,
    );
  }

  /**
   * The Placement Analytics page (UI §28, FR-070 to FR-074).
   *
   * Every figure is derived from the student's own application events and records,
   * so each is "from your records" and none is a model's estimate (FR-073). The
   * calculations are pure functions in the shared package; this only loads the
   * data, applies the period and filters, and assembles the answer.
   */
  async overview(userId: string, query: AnalyticsQuery, now: Date = new Date()) {
    const data = await loadAnalyticsData(this.prisma as unknown as PrismaClient, userId);
    const period = resolvePeriod(
      query.period,
      now,
      {
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
      },
      data.earliest,
    );
    const filters: AnalyticsFilters = {
      channel: query.channel,
      companyId: query.companyId,
      role: query.role,
    };

    const cohort = cohortFor(data.applications, filters, period);
    const metrics = computeMetrics(cohort);
    const previous = period.previous
      ? computeMetrics(cohortFor(data.applications, filters, period.previous))
      : null;
    const funnel = computeFunnel(cohort);
    const byType = breakdown(cohort, 'type');
    const channels = compareChannels(data.applications, filters, period);
    const oa = campusStats(data.drives, filters, period);

    // Preparation is drawn over at most the last half year, so "all time" stays readable.
    const prepFrom = new Date(
      Math.max(period.from.getTime(), period.to.getTime() - 26 * 7 * 86_400_000),
    );

    return {
      period: {
        key: period.key,
        label: period.label,
        from: period.from.toISOString(),
        to: period.to.toISOString(),
        previous: period.previous
          ? { from: period.previous.from.toISOString(), to: period.previous.to.toISOString() }
          : null,
      },
      filters,
      companies: data.companies,
      metrics,
      previous,
      funnel,
      activity: activitySeries(data.applications, filters, period),
      byCompany: breakdown(cohort, 'company'),
      byType,
      channels,
      oa,
      preparation: preparationWeeks(data, { from: prepFrom, to: period.to }),
      insights: computeInsights({
        now,
        cohort,
        metrics,
        funnel,
        byType,
        channels,
        oa,
        allApplications: data.applications,
        filters,
        studySessions: data.studySessions,
      }),
      // FR-073: nothing on this page is estimated by a model. When one is, it is marked.
      provenance: 'DERIVED' as const,
    };
  }

  /** The stored headline figures, for a trend over time. */
  snapshots(userId: string, metric?: string) {
    return this.prisma.metricSnapshot.findMany({
      where: { userId, ...(metric ? { metric } : {}) },
      orderBy: { periodEnd: 'asc' },
      take: 500,
    });
  }

  /** Recomputes this student's snapshots and funnel log in the background (NFR-002). */
  refresh(userId: string) {
    return this.jobs.enqueue({
      queue: 'analytics',
      name: 'snapshot',
      userId,
      data: { kind: 'SNAPSHOT' },
      progressMessage: 'Updating your analytics...',
    });
  }

  async dashboard(userId: string) {
    const [apps, roles, upcoming, overdueFollowUps] = await Promise.all([
      this.loadApplications(userId),
      this.prisma.targetRole.findMany({
        where: { userId, isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { title: true, category: true },
      }),
      this.calendar.upcoming(userId, 6),
      this.prisma.followUp.count({
        where: { userId, status: 'SCHEDULED', scheduledAt: { lt: new Date() } },
      }),
    ]);

    const ranks = apps.map((a) => furthestRank(a.stageEvents));
    const reached = (stage: Parameters<typeof rankOf>[0]) =>
      ranks.filter((r) => r >= (rankOf(stage) ?? Infinity)).length;

    // Archived applications still count in the totals above (archiving hides one from a
    // list, it does not un-happen it), but they are not "in play".
    const active = apps.filter((a) => !isTerminal(a.stage) && !a.isArchived).length;
    const assessments = reached('OA_PPT');

    const pulse = {
      readiness: computeReadiness({ activeApplications: active, reachedAssessment: assessments }),
      counts: {
        applications: apps.length,
        assessments,
        interviews: reached('TECHNICAL_INTERVIEW'),
        offers: reached('OFFER'),
      },
    };

    return {
      targetRoles: roles,
      pulse,
      upcoming,
      attention: await this.attention(userId, apps, upcoming, overdueFollowUps),
    };
  }

  /**
   * Attention Required (UI §13, FR-043): "useful rather than alarming". Each item
   * is something the student can act on, and the section is allowed to be empty.
   */
  private async attention(
    userId: string,
    apps: Awaited<ReturnType<AnalyticsService['loadApplications']>>,
    upcoming: Awaited<ReturnType<CalendarService['upcoming']>>,
    overdueFollowUps: number,
  ): Promise<AttentionItem[]> {
    const items: AttentionItem[] = [];
    const now = Date.now();

    if (overdueFollowUps > 0) {
      items.push({
        id: 'followups',
        kind: 'followups',
        tone: 'warning',
        title: `${overdueFollowUps} follow-up${overdueFollowUps === 1 ? ' is' : 's are'} overdue`,
        href: '/inbox?tab=followups',
      });
    }

    for (const event of upcoming) {
      const hours = (event.startsAt.getTime() - now) / (60 * 60 * 1000);
      if (hours > 48) continue;
      const company = event.application?.opportunity.company.name;
      items.push({
        id: `event-${event.id}`,
        kind: 'event',
        tone: 'info',
        title: company ? `${company}: ${event.title}` : event.title,
        href: event.application ? `/applications/${event.application.id}` : '/calendar',
        startsAt: event.startsAt.toISOString(),
      });
    }

    // Waiting on someone for a week with nothing logged. Early-pipeline items
    // (discovered, saved) are the student's own list, not "waiting".
    const stale = apps.filter(
      (a) =>
        !isTerminal(a.stage) &&
        !a.isArchived &&
        (rankOf(a.stage) ?? 0) >= (rankOf('APPLIED') ?? 2) &&
        now - a.lastActivityAt.getTime() > 7 * DAY,
    );
    if (stale.length > 0) {
      items.push({
        id: 'stale',
        kind: 'stale',
        tone: 'warning',
        title: `${stale.length} application${stale.length === 1 ? ' has' : 's have'} had no activity for a week`,
        href: '/applications',
      });
    }

    const offers = apps.filter((a) => a.stage === 'OFFER');
    if (offers.length > 0) {
      items.push({
        id: 'offers',
        kind: 'offer',
        tone: 'success',
        title: `${offers.length} offer${offers.length === 1 ? '' : 's'} to decide on`,
        href: '/applications',
      });
    }

    // Companies that answered today (UI 13): one count for each company, not each message.
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const repliedToday = await this.prisma.emailMessage.findMany({
      where: {
        userId,
        direction: 'INBOUND',
        isDemo: false,
        companyId: { not: null },
        sentAt: { gte: startOfDay },
      },
      distinct: ['companyId'],
      select: { companyId: true },
    });
    if (repliedToday.length > 0) {
      items.push({
        id: 'replies',
        kind: 'progress',
        tone: 'success',
        title: `${repliedToday.length} compan${repliedToday.length === 1 ? 'y' : 'ies'} replied today`,
        href: '/inbox',
      });
    }

    const movedThisWeek = await this.prisma.applicationEvent.findMany({
      where: { userId, type: 'STAGE_CHANGED', createdAt: { gte: new Date(now - 7 * DAY) } },
      distinct: ['applicationId'],
      select: { applicationId: true },
    });
    if (movedThisWeek.length > 0) {
      items.push({
        id: 'progress',
        kind: 'progress',
        tone: 'success',
        title: `${movedThisWeek.length} application${movedThisWeek.length === 1 ? '' : 's'} moved forward this week`,
        href: '/applications',
      });
    }

    return items;
  }
}
