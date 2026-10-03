import { Injectable } from '@nestjs/common';
import {
  buildFunnel,
  computeReadiness,
  furthestRank,
  isTerminal,
  rankOf,
  type ApplicationChannel,
  type StageEvent,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';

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
  ) {}

  /** The student's applications with the events needed to derive progress. */
  private async loadApplications(userId: string) {
    const rows = await this.prisma.application.findMany({
      where: { userId, isArchived: false },
      select: {
        id: true,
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

    const active = apps.filter((a) => !isTerminal(a.stage)).length;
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
        href: '/off-campus',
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
