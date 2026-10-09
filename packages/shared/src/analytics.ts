import { countCampus, type CampusCounts, type DriveFacts } from './campus';
import type { ApplicationChannel, ApplicationStage, CampusEventType, StageOutcome } from './enums';
import { buildFunnel, furthestRank, type FunnelRow } from './funnel';
import { rankOf, type StageEvent } from './stages';

/**
 * Placement analytics (FR-070 to FR-074, UI §28, §29).
 *
 * Pure functions over plain data, so the numbers can be unit tested and the same
 * code serves the live page and the nightly snapshot job. Everything is derived
 * from `ApplicationEvent` history, never from the cached stage (D-025), so a
 * figure can always be reconciled with the timeline it came from (§12.6) and a
 * correction cannot leave a phantom offer behind.
 *
 * The one idea to hold on to: figures are about a **cohort** — the applications
 * the student sent in the chosen period — and say how far those got. That keeps a
 * rate honest (it is out of the applications that could have progressed) and
 * stops a quiet month from looking like a bad one.
 */

// ---- input ------------------------------------------------------------------------

export interface AnalyticsApplication {
  readonly id: string;
  readonly channel: ApplicationChannel;
  readonly companyId: string;
  readonly companyName: string;
  readonly title: string;
  readonly type: string;
  readonly stage: ApplicationStage;
  readonly events: readonly StageEvent[];
}

export interface AnalyticsDrive {
  readonly companyId: string;
  readonly title: string;
  readonly driveDate: Date | null;
  readonly stages: readonly { kind: CampusEventType; outcome: StageOutcome }[];
  readonly events: readonly {
    type: CampusEventType;
    attendance: 'NOT_APPLICABLE' | 'REGISTERED' | 'ATTENDED' | 'MISSED' | 'EXCUSED';
    startsAt: Date;
  }[];
  /** The drive's application history, for interviews and offers reached. */
  readonly applicationEvents: readonly StageEvent[];
}

export interface AnalyticsData {
  readonly applications: readonly AnalyticsApplication[];
  readonly drives: readonly AnalyticsDrive[];
  readonly studySessions: readonly { startedAt: Date; minutes: number }[];
  readonly tasksCompleted: readonly { completedAt: Date; category: string }[];
}

export interface AnalyticsFilters {
  readonly channel: ApplicationChannel | 'ALL';
  readonly companyId?: string;
  /** Matches any part of the role title, ignoring case. */
  readonly role?: string;
}

// ---- periods ----------------------------------------------------------------------------

export const PERIOD_KEYS = ['7d', '30d', '90d', 'all', 'custom'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export interface Period {
  readonly key: PeriodKey;
  readonly label: string;
  readonly from: Date;
  /** Exclusive. */
  readonly to: Date;
  /** The same length immediately before, for "vs the period before"; null for all time. */
  readonly previous: { readonly from: Date; readonly to: Date } | null;
}

const DAY = 24 * 60 * 60 * 1000;

const startOfUtcDay = (d: Date): Date =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * The window a period names, ending at the end of today. "Last 30 days" is the 30
 * days including today. `earliest` anchors "all time" at the student's first
 * activity, so its charts are not mostly empty space.
 */
export function resolvePeriod(
  key: PeriodKey,
  now: Date,
  custom?: { from?: Date; to?: Date },
  earliest?: Date | null,
): Period {
  const end = new Date(startOfUtcDay(now).getTime() + DAY);
  if (key === 'all') {
    const from = earliest ? startOfUtcDay(earliest) : new Date(end.getTime() - 30 * DAY);
    return { key, label: 'All time', from, to: end, previous: null };
  }
  if (key === 'custom') {
    const to = custom?.to ? new Date(startOfUtcDay(custom.to).getTime() + DAY) : end;
    const from = custom?.from ? startOfUtcDay(custom.from) : new Date(to.getTime() - 30 * DAY);
    const length = Math.max(DAY, to.getTime() - from.getTime());
    return {
      key,
      label: 'Custom range',
      from,
      to,
      previous: { from: new Date(from.getTime() - length), to: from },
    };
  }
  const days = key === '7d' ? 7 : key === '90d' ? 90 : 30;
  const from = new Date(end.getTime() - days * DAY);
  return {
    key,
    label: `Last ${days} days`,
    from,
    to: end,
    previous: { from: new Date(from.getTime() - days * DAY), to: from },
  };
}

// ---- milestones ----------------------------------------------------------------------------

const isExit = (stage: ApplicationStage): boolean => stage === 'REJECTED' || stage === 'WITHDRAWN';

/** Events still in force: not superseded by a correction. */
function inForce(events: readonly StageEvent[]): StageEvent[] {
  const superseded = new Set(events.map((e) => e.correctsEventId).filter(Boolean) as string[]);
  return events.filter((e) => !superseded.has(e.id));
}

/**
 * When an application first reached a stage or beyond, from events still in force,
 * or null if it never did. Cumulative, like the funnel: reaching the interview
 * counts as having reached "applied" at the time of the earliest such event.
 */
export function reachedAt(events: readonly StageEvent[], stage: ApplicationStage): Date | null {
  const threshold = rankOf(stage);
  if (threshold === undefined) return null;
  let best: Date | null = null;
  for (const event of inForce(events)) {
    if (!event.toStage || isExit(event.toStage)) continue;
    const rank = rankOf(event.toStage);
    if (rank === undefined || rank < threshold) continue;
    if (!best || event.occurredAt < best) best = event.occurredAt;
  }
  return best;
}

/** When a still-valid rejection or withdrawal happened. */
export function exitedAt(events: readonly StageEvent[]): Date | null {
  let best: Date | null = null;
  for (const event of inForce(events)) {
    if (event.toStage && isExit(event.toStage) && (!best || event.occurredAt < best))
      best = event.occurredAt;
  }
  return best;
}

export interface Milestones {
  readonly applied: Date | null;
  readonly responded: Date | null;
  readonly assessment: Date | null;
  readonly interview: Date | null;
  readonly offer: Date | null;
  readonly exited: Date | null;
}

export function milestones(events: readonly StageEvent[]): Milestones {
  return {
    applied: reachedAt(events, 'APPLIED'),
    responded: reachedAt(events, 'ACKNOWLEDGED'),
    assessment: reachedAt(events, 'OA_PPT'),
    interview: reachedAt(events, 'TECHNICAL_INTERVIEW'),
    offer: reachedAt(events, 'OFFER'),
    exited: exitedAt(events),
  };
}

// ---- filtering and the cohort ---------------------------------------------------------------------

export function matchesFilters(
  app: Pick<AnalyticsApplication, 'channel' | 'companyId' | 'title'>,
  filters: AnalyticsFilters,
): boolean {
  if (filters.channel !== 'ALL' && app.channel !== filters.channel) return false;
  if (filters.companyId && app.companyId !== filters.companyId) return false;
  if (
    filters.role?.trim() &&
    !app.title.toLowerCase().includes(filters.role.trim().toLowerCase())
  ) {
    return false;
  }
  return true;
}

/** The applications sent in the window (by when each first reached Applied), under the filters. */
export function cohortFor(
  apps: readonly AnalyticsApplication[],
  filters: AnalyticsFilters,
  window: { from: Date; to: Date },
): AnalyticsApplication[] {
  return apps.filter((app) => {
    if (!matchesFilters(app, filters)) return false;
    const applied = reachedAt(app.events, 'APPLIED');
    return applied !== null && applied >= window.from && applied < window.to;
  });
}

// ---- headline metrics (FR-070) ---------------------------------------------------------------------

export interface Rate {
  readonly numerator: number;
  readonly denominator: number;
  /** 0 to 1, or null when there is nothing to divide by. */
  readonly value: number | null;
}

export const rate = (numerator: number, denominator: number): Rate => ({
  numerator,
  denominator,
  value: denominator === 0 ? null : numerator / denominator,
});

export interface Metrics {
  readonly applied: number;
  readonly responded: number;
  readonly interviews: number;
  readonly offers: number;
  /** Out of applications sent (UI §28's four headline numbers). */
  readonly responseRate: Rate;
  readonly interviewRate: Rate;
  readonly offerRate: Rate;
  /** Between consecutive steps (FR-070). */
  readonly applicationToResponse: Rate;
  readonly responseToInterview: Rate;
  readonly interviewToOffer: Rate;
}

export function computeMetrics(cohort: readonly AnalyticsApplication[]): Metrics {
  const reached = (stage: ApplicationStage) =>
    cohort.filter((a) => furthestRank(a.events) >= (rankOf(stage) ?? Infinity)).length;
  const applied = cohort.length;
  const responded = reached('ACKNOWLEDGED');
  const interviews = reached('TECHNICAL_INTERVIEW');
  const offers = reached('OFFER');
  return {
    applied,
    responded,
    interviews,
    offers,
    responseRate: rate(responded, applied),
    interviewRate: rate(interviews, applied),
    offerRate: rate(offers, applied),
    applicationToResponse: rate(responded, applied),
    responseToInterview: rate(interviews, responded),
    interviewToOffer: rate(offers, interviews),
  };
}

export function computeFunnel(cohort: readonly AnalyticsApplication[]): FunnelRow[] {
  return buildFunnel(
    cohort.map((a) => ({ channel: a.channel, events: a.events })),
    'ALL',
  );
}

// ---- activity over time (FR-072) ----------------------------------------------------------------------

export type Bucket = 'day' | 'week';

/** Daily for a month or less, weekly beyond that, so a long range is not 400 points. */
export function bucketFor(window: { from: Date; to: Date }): Bucket {
  return (window.to.getTime() - window.from.getTime()) / DAY <= 35 ? 'day' : 'week';
}

/** UTC midnight, or the Monday of the week. */
export function bucketStart(date: Date, bucket: Bucket): Date {
  const day = startOfUtcDay(date);
  if (bucket === 'day') return day;
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY);
}

function bucketStarts(window: { from: Date; to: Date }, bucket: Bucket): Date[] {
  const step = bucket === 'day' ? DAY : 7 * DAY;
  const out: Date[] = [];
  for (let t = bucketStart(window.from, bucket).getTime(); t < window.to.getTime(); t += step) {
    out.push(new Date(t));
  }
  return out;
}

export interface ActivityPoint {
  readonly start: string;
  readonly applied: number;
  readonly responses: number;
  readonly interviews: number;
}

/**
 * How much happened in each day or week: applications sent, responses received
 * and interviews reached, by when each actually happened. Unlike the metrics this
 * is not a cohort — it is activity — so it counts a response this week to an
 * application sent last month.
 */
export function activitySeries(
  apps: readonly AnalyticsApplication[],
  filters: AnalyticsFilters,
  window: { from: Date; to: Date },
): { bucket: Bucket; points: ActivityPoint[] } {
  const bucket = bucketFor(window);
  const counts = new Map(
    bucketStarts(window, bucket).map((d) => [
      d.getTime(),
      { applied: 0, responses: 0, interviews: 0 },
    ]),
  );
  const add = (at: Date | null, key: 'applied' | 'responses' | 'interviews') => {
    if (!at || at < window.from || at >= window.to) return;
    const slot = counts.get(bucketStart(at, bucket).getTime());
    if (slot) slot[key] += 1;
  };
  for (const app of apps) {
    if (!matchesFilters(app, filters)) continue;
    const m = milestones(app.events);
    add(m.applied, 'applied');
    add(m.responded, 'responses');
    add(m.interview, 'interviews');
  }
  return {
    bucket,
    points: [...counts.entries()].map(([t, c]) => ({ start: new Date(t).toISOString(), ...c })),
  };
}

// ---- breakdowns (UI §28 "Response rate") ----------------------------------------------------------------

export interface BreakdownRow {
  readonly key: string;
  readonly label: string;
  readonly applied: number;
  readonly responded: number;
  readonly response: Rate;
}

export function breakdown(
  cohort: readonly AnalyticsApplication[],
  by: 'company' | 'type',
  limit = 8,
): BreakdownRow[] {
  const groups = new Map<string, { label: string; applied: number; responded: number }>();
  for (const app of cohort) {
    const key = by === 'company' ? app.companyId : app.type;
    const label = by === 'company' ? app.companyName : app.type;
    const row = groups.get(key) ?? { label, applied: 0, responded: 0 };
    row.applied += 1;
    if (furthestRank(app.events) >= (rankOf('ACKNOWLEDGED') ?? Infinity)) row.responded += 1;
    groups.set(key, row);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, ...g, response: rate(g.responded, g.applied) }))
    .sort((a, b) => b.applied - a.applied || (b.response.value ?? 0) - (a.response.value ?? 0))
    .slice(0, limit);
}

// ---- on-campus against off-campus ----------------------------------------------------------------------------

export interface ChannelRow {
  readonly channel: ApplicationChannel;
  readonly metrics: Metrics;
}

export function compareChannels(
  apps: readonly AnalyticsApplication[],
  filters: AnalyticsFilters,
  window: { from: Date; to: Date },
): ChannelRow[] {
  return (['ON_CAMPUS', 'OFF_CAMPUS'] as const).map((channel) => ({
    channel,
    metrics: computeMetrics(cohortFor(apps, { ...filters, channel }, window)),
  }));
}

// ---- campus assessments (FR-071) -------------------------------------------------------------------------------

export interface OaStats extends CampusCounts {
  /** Of the assessments received, how many were attempted. */
  readonly participation: Rate;
  /** Of the assessments attempted, how many were cleared. */
  readonly clearance: Rate;
}

/**
 * Campus counts for the drives that fall in the window: a drive counts if its
 * date, or any of its events, does. Interviews and offers come from the
 * application's own history, so they agree with the funnel.
 */
export function campusStats(
  drives: readonly AnalyticsDrive[],
  filters: AnalyticsFilters,
  window: { from: Date; to: Date },
): OaStats {
  const inWindow = (d: Date | null) => d !== null && d >= window.from && d < window.to;
  const facts: DriveFacts[] = [];
  if (filters.channel !== 'OFF_CAMPUS') {
    for (const drive of drives) {
      if (filters.companyId && drive.companyId !== filters.companyId) continue;
      if (
        filters.role?.trim() &&
        !drive.title.toLowerCase().includes(filters.role.trim().toLowerCase())
      )
        continue;
      if (!inWindow(drive.driveDate) && !drive.events.some((e) => inWindow(e.startsAt))) continue;
      const reached = furthestRank(drive.applicationEvents);
      facts.push({
        stages: drive.stages,
        events: drive.events,
        reachedInterview: reached >= (rankOf('TECHNICAL_INTERVIEW') ?? Infinity),
        reachedOffer: reached >= (rankOf('OFFER') ?? Infinity),
      });
    }
  }
  const counts = countCampus(facts);
  return {
    ...counts,
    participation: rate(counts.oasAttempted, counts.oasReceived),
    clearance: rate(counts.oasCleared, counts.oasAttempted),
  };
}

// ---- preparation activity -----------------------------------------------------------------------------------------

export interface PreparationWeek {
  readonly start: string;
  readonly hours: number;
  readonly tasksDone: number;
}

export function preparationWeeks(
  data: Pick<AnalyticsData, 'studySessions' | 'tasksCompleted'>,
  window: { from: Date; to: Date },
): PreparationWeek[] {
  const weeks = new Map(
    bucketStarts(window, 'week').map((d) => [d.getTime(), { minutes: 0, tasksDone: 0 }]),
  );
  for (const s of data.studySessions) {
    if (s.startedAt < window.from || s.startedAt >= window.to) continue;
    const slot = weeks.get(bucketStart(s.startedAt, 'week').getTime());
    if (slot) slot.minutes += s.minutes;
  }
  for (const t of data.tasksCompleted) {
    if (t.completedAt < window.from || t.completedAt >= window.to) continue;
    const slot = weeks.get(bucketStart(t.completedAt, 'week').getTime());
    if (slot) slot.tasksDone += 1;
  }
  return [...weeks.entries()].map(([t, w]) => ({
    start: new Date(t).toISOString(),
    hours: Math.round((w.minutes / 60) * 10) / 10,
    tasksDone: w.tasksDone,
  }));
}

// ---- insights (UI §29) ---------------------------------------------------------------------------------------------

export interface Insight {
  readonly id: string;
  /** One sentence, with the real numbers in it. */
  readonly text: string;
  /** What it was computed from, so it can be checked. */
  readonly evidence: string;
}

const pct = (r: Rate): string => (r.value === null ? '—' : `${Math.round(r.value * 100)}%`);
const MIN_GROUP = 3;
const MIN_GAP = 0.15;

function humaniseType(value: string): string {
  return value.toLowerCase().replace(/_/g, ' ');
}

export interface InsightInput {
  readonly now: Date;
  readonly cohort: readonly AnalyticsApplication[];
  readonly metrics: Metrics;
  readonly funnel: readonly FunnelRow[];
  readonly byType: readonly BreakdownRow[];
  readonly channels: readonly ChannelRow[];
  readonly oa: OaStats;
  readonly allApplications: readonly AnalyticsApplication[];
  readonly filters: AnalyticsFilters;
  readonly studySessions: readonly { startedAt: Date; minutes: number }[];
  /** Placement Memory, for observations about what keeps costing the student (UI §29). */
  readonly memory?: InsightMemory;
}

export interface InsightMemory {
  readonly rounds: readonly {
    readonly confidence: 'LOW' | 'MEDIUM' | 'HIGH' | null;
    readonly outcome: 'PENDING' | 'CLEARED' | 'NOT_CLEARED' | 'WAITLISTED' | 'SKIPPED';
  }[];
  readonly weaknesses: readonly {
    readonly label: string;
    readonly occurrences: number;
    readonly resolved: boolean;
    /** The topic it is about, and minutes studied on it in the last 30 days; null if no topic. */
    readonly topic: { readonly name: string; readonly studyMinutes30d: number } | null;
  }[];
}

/**
 * Observations computed from the student's own records — never generic advice,
 * never a statement a number does not support. Each carries the figures it rests
 * on. A rule that lacks enough data to say something real says nothing; if no rule
 * has anything to say, the section says what data it is waiting for.
 */
export function computeInsights(input: InsightInput): Insight[] {
  const out: Insight[] = [];
  const { metrics, cohort } = input;

  // 1. Which kind of role gets answered more.
  const types = input.byType.filter((t) => t.applied >= MIN_GROUP);
  if (types.length >= 2) {
    const sorted = [...types].sort((a, b) => (b.response.value ?? 0) - (a.response.value ?? 0));
    const best = sorted[0];
    const worst = sorted.at(-1);
    if (best && worst && (best.response.value ?? 0) - (worst.response.value ?? 0) >= MIN_GAP) {
      out.push({
        id: 'role-type-response',
        text: `Your response rate is higher for ${humaniseType(best.label)} roles (${best.responded} of ${best.applied}, ${pct(best.response)}) than for ${humaniseType(worst.label)} roles (${worst.responded} of ${worst.applied}, ${pct(worst.response)}).`,
        evidence: `${best.applied + worst.applied} applications compared by role type.`,
      });
    }
  }

  // 2. On-campus against off-campus, on reaching an interview.
  const [campus, offCampus] = input.channels;
  if (
    campus &&
    offCampus &&
    input.filters.channel === 'ALL' &&
    campus.metrics.applied >= MIN_GROUP &&
    offCampus.metrics.applied >= MIN_GROUP
  ) {
    const a = campus.metrics.interviewRate;
    const b = offCampus.metrics.interviewRate;
    const gap = (a.value ?? 0) - (b.value ?? 0);
    if (Math.abs(gap) >= MIN_GAP) {
      const [hi, lo, hiName, loName] =
        gap > 0 ? [a, b, 'On-campus', 'off-campus'] : [b, a, 'Off-campus', 'on-campus'];
      out.push({
        id: 'channel-interviews',
        text: `${hiName} applications reach an interview more often (${hi.numerator} of ${hi.denominator}, ${pct(hi)}) than ${loName} ones (${lo.numerator} of ${lo.denominator}, ${pct(lo)}).`,
        evidence: `${campus.metrics.applied + offCampus.metrics.applied} applications split by channel.`,
      });
    }
  }

  // 3. The biggest drop in the funnel.
  const steps = input.funnel;
  let worst: { from: string; to: string; kept: number; of: number; conv: number } | null = null;
  for (let i = 1; i < steps.length; i += 1) {
    const prev = steps[i - 1];
    const step = steps[i];
    if (!prev || !step || prev.count < 5 || step.conversionFromPrevious === null) continue;
    // The funnel states conversion as a whole percentage.
    const fraction = step.conversionFromPrevious / 100;
    if (!worst || fraction < worst.conv) {
      worst = {
        from: prev.label,
        to: step.label,
        kept: step.count,
        of: prev.count,
        conv: fraction,
      };
    }
  }
  if (worst && worst.conv < 0.6) {
    out.push({
      id: 'biggest-drop',
      text: `The biggest drop is between ${worst.from} and ${worst.to}: ${worst.kept} of ${worst.of} went on (${Math.round(worst.conv * 100)}%).`,
      evidence: `Funnel of ${metrics.applied} applications.`,
    });
  }

  // 4. How long replies take, and who has waited longer than that.
  const waits: number[] = [];
  const day = DAY;
  for (const app of cohort) {
    const m = milestones(app.events);
    if (m.applied && m.responded && m.responded >= m.applied) {
      waits.push((m.responded.getTime() - m.applied.getTime()) / day);
    }
  }
  if (waits.length >= MIN_GROUP) {
    waits.sort((a, b) => a - b);
    const median = waits[Math.floor(waits.length / 2)] as number;
    const days = Math.max(1, Math.round(median));
    const silent = cohort.filter((app) => {
      const m = milestones(app.events);
      return (
        m.applied &&
        !m.responded &&
        !m.exited &&
        (input.now.getTime() - m.applied.getTime()) / day > Math.max(7, median)
      );
    });
    out.push({
      id: 'reply-time',
      text:
        silent.length > 0
          ? `Companies that replied did so in a median of ${days} ${days === 1 ? 'day' : 'days'}. ${silent.length} ${silent.length === 1 ? 'application is' : 'applications are'} older than that with no reply, which makes them worth a follow-up.`
          : `Companies that replied did so in a median of ${days} ${days === 1 ? 'day' : 'days'}, and nothing is waiting longer than that.`,
      evidence: `${waits.length} replies measured.`,
    });
  }

  // 5. Assessments that stall.
  const atOa = cohort.filter((a) => furthestRank(a.events) >= (rankOf('OA_PPT') ?? Infinity));
  const stalled = atOa.filter(
    (a) => furthestRank(a.events) < (rankOf('TECHNICAL_INTERVIEW') ?? Infinity),
  );
  if (atOa.length >= MIN_GROUP && stalled.length / atOa.length >= 0.5) {
    out.push({
      id: 'stalled-at-assessment',
      text: `${stalled.length} of the ${atOa.length} applications that reached the assessment stage have not gone on to an interview.`,
      evidence: `${atOa.length} applications reached the assessment.`,
    });
  }

  // 6. Campus assessments.
  if (input.oa.oasAttempted >= MIN_GROUP) {
    out.push({
      id: 'oa-clearance',
      text: `You cleared ${input.oa.oasCleared} of the ${input.oa.oasAttempted} online assessments you attempted (${pct(input.oa.clearance)}).`,
      evidence: `${input.oa.oasReceived} assessments received on campus.`,
    });
  }

  // 7. Study time, this fortnight against the last.
  const nowMs = input.now.getTime();
  const sum = (from: number, to: number) =>
    input.studySessions
      .filter((s) => s.startedAt.getTime() >= from && s.startedAt.getTime() < to)
      .reduce((total, s) => total + s.minutes, 0);
  const recent = sum(nowMs - 14 * day, nowMs);
  const before = sum(nowMs - 28 * day, nowMs - 14 * day);
  if (recent + before > 0) {
    const hours = (m: number) => `${Math.round((m / 60) * 10) / 10} h`;
    out.push({
      id: 'study-time',
      text:
        before === 0
          ? `You studied ${hours(recent)} in the last two weeks, with nothing recorded the fortnight before.`
          : `You studied ${hours(recent)} in the last two weeks, ${recent >= before ? 'up' : 'down'} from ${hours(before)} the fortnight before.`,
      evidence: 'Study sessions you recorded or completed.',
    });
  }

  // 8. Placement Memory: what keeps coming back, and whether feeling sure meant clearing it.
  const memory = input.memory;
  if (memory) {
    const open = memory.weaknesses
      .filter((w) => !w.resolved && w.occurrences >= 2)
      .sort((a, b) => b.occurrences - a.occurrences);
    const top = open[0];
    if (top && memory.rounds.length >= 2) {
      out.push({
        id: 'repeated-weakness',
        text: `“${top.label}” has come up in ${top.occurrences} of your ${memory.rounds.length} recorded rounds.`,
        evidence: `${memory.rounds.length} rounds recorded in Placement Memory.`,
      });
    }

    const decided = memory.rounds.filter(
      (r) => r.outcome === 'CLEARED' || r.outcome === 'NOT_CLEARED',
    );
    const sure = decided.filter((r) => r.confidence === 'HIGH');
    const rest = decided.filter((r) => r.confidence !== 'HIGH');
    if (sure.length >= 2 && rest.length >= 2) {
      const rate = (rows: typeof decided) =>
        rows.filter((r) => r.outcome === 'CLEARED').length / rows.length;
      if (Math.abs(rate(sure) - rate(rest)) >= MIN_GAP) {
        const cleared = (rows: typeof decided) =>
          rows.filter((r) => r.outcome === 'CLEARED').length;
        out.push({
          id: 'confidence-outcome',
          text: `Rounds you felt confident about were cleared ${cleared(sure)} of ${sure.length}, against ${cleared(rest)} of ${rest.length} for the others.`,
          evidence: `${decided.length} rounds with a result and a recorded confidence.`,
        });
      }
    }

    const gap = open.find((w) => w.topic && w.topic.studyMinutes30d < 60);
    if (gap?.topic) {
      out.push({
        id: 'weakness-study-gap',
        text: `“${gap.label}” has come up ${gap.occurrences} times, and you have logged ${gap.topic.studyMinutes30d} minutes on ${gap.topic.name} in the last 30 days.`,
        evidence: 'Study sessions on the topic it is about.',
      });
    }
  }

  if (out.length === 0 && metrics.applied < 5) {
    return [
      {
        id: 'not-enough-data',
        text: `Not enough data in this period to say anything real yet. Observations appear once you have at least 5 applications sent; you have ${metrics.applied}.`,
        evidence: 'No observation is shown unless the numbers support it.',
      },
    ];
  }
  return out.slice(0, 7);
}
