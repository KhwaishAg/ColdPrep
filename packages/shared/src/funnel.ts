import type { ApplicationChannel, ApplicationStage } from './enums';
import { rankOf, type StageEvent } from './stages';

/**
 * The application funnel and the readiness figure (UI §10, §14, FR-042).
 *
 * Both are computed from the **event history**, not from the cached
 * `Application.stage`, so a dashboard count can always be reconciled with the
 * timeline it came from (acceptance criterion §12.6, NFR-015). Pure functions,
 * so that reconciliation is a unit test rather than a hope.
 */

/** UI §14: Applied, Shortlisted, OA, Interview, Offer. */
export const FUNNEL_STEPS = [
  { key: 'applied', label: 'Applied', from: 'APPLIED' },
  { key: 'shortlisted', label: 'Shortlisted', from: 'ACKNOWLEDGED' },
  { key: 'assessment', label: 'Assessment', from: 'OA_PPT' },
  { key: 'interview', label: 'Interview', from: 'TECHNICAL_INTERVIEW' },
  { key: 'offer', label: 'Offer', from: 'OFFER' },
] as const satisfies readonly { key: string; label: string; from: ApplicationStage }[];

export type FunnelKey = (typeof FUNNEL_STEPS)[number]['key'];

/**
 * The furthest rank an application has reached, from events still in force.
 *
 * A superseded event (one a correction replaced) does not count: moving
 * something to OFFER by mistake and correcting it must not leave a phantom offer
 * in the funnel. A rejection or withdrawal is an exit, not progress, so it does
 * not raise the rank — an application rejected after the OA still *reached* the
 * OA, which is exactly what a funnel should say.
 */
export function furthestRank(events: readonly StageEvent[]): number {
  const superseded = new Set(events.map((e) => e.correctsEventId).filter(Boolean) as string[]);
  let best = -1;
  for (const event of events) {
    if (!event.toStage || superseded.has(event.id)) continue;
    if (event.toStage === 'REJECTED' || event.toStage === 'WITHDRAWN') continue;
    const rank = rankOf(event.toStage);
    if (rank !== undefined && rank > best) best = rank;
  }
  return best;
}

export interface FunnelApplication {
  readonly channel: ApplicationChannel;
  readonly events: readonly StageEvent[];
}

export interface FunnelRow {
  readonly key: FunnelKey;
  readonly label: string;
  readonly count: number;
  /** Share of the previous step that reached this one; null for the first step or an empty previous step. */
  readonly conversionFromPrevious: number | null;
}

/**
 * Counts applications that reached each step. `channel` filters; `ALL` does not.
 * Because "reached" is cumulative, the counts can only go down the funnel.
 */
export function buildFunnel(
  applications: readonly FunnelApplication[],
  channel: ApplicationChannel | 'ALL' = 'ALL',
): FunnelRow[] {
  const pool = channel === 'ALL' ? applications : applications.filter((a) => a.channel === channel);
  const ranks = pool.map((a) => furthestRank(a.events));

  return FUNNEL_STEPS.map((step) => {
    const threshold = rankOf(step.from) ?? Number.POSITIVE_INFINITY;
    const count = ranks.filter((rank) => rank >= threshold).length;
    return {
      key: step.key,
      label: step.label,
      count,
      conversionFromPrevious: null as number | null,
    };
  }).map((row, index, rows) => {
    const previous = rows[index - 1];
    return {
      ...row,
      conversionFromPrevious:
        previous && previous.count > 0 ? Math.round((row.count / previous.count) * 100) : null,
    };
  });
}

export interface ReadinessInputs {
  /** Applications still in play (not rejected, withdrawn or archived). */
  readonly activeApplications: number;
  /** Applications that reached an assessment or beyond. */
  readonly reachedAssessment: number;
  /**
   * The preparation hub's overall figure (0-100), or null when no plan is being worked on.
   * Left out, it is not counted and is named as not counted yet.
   */
  readonly preparation?: number | null;
  /**
   * Assessments and interviews in the next 14 days, with how ready each is (0-100; no plan counts
   * as 0, since nothing has been prepared). An empty list means nothing is coming up, which is
   * not a gap. Left out, it is not counted yet.
   */
  readonly upcoming?: readonly { readonly name: string; readonly progress: number }[];
  /** Recorded rounds that were cleared or not cleared, with how many were cleared. */
  readonly rounds?: { readonly decided: number; readonly cleared: number };
}

export interface ReadinessComponent {
  readonly key: string;
  readonly label: string;
  /** 0-100. */
  readonly value: number;
  /** Share of the score, after the parts that are not counted are set aside. */
  readonly weight: number;
  readonly detail: string;
}

export interface Readiness {
  /** 0-100. Only ever shown with its breakdown. */
  readonly score: number;
  readonly components: readonly ReadinessComponent[];
  /** Inputs the spec names that cannot be counted yet, so the UI says so rather than pretend. */
  readonly pendingInputs: readonly string[];
  /** Parts that are not a gap, only not applicable right now, with why. */
  readonly notes: readonly string[];
}

/** What counts as "full marks" for each part. Stated in the UI, never hidden. */
export const READINESS_TARGETS = { activeApplications: 10, reachedAssessment: 4 } as const;
/** How far ahead an assessment counts as upcoming for readiness. */
export const READINESS_UPCOMING_DAYS = 14;
/** Decided rounds needed before the record of how they went says anything. */
export const READINESS_MIN_ROUNDS = 3;

const WEIGHTS = {
  breadth: 20,
  depth: 20,
  preparation: 30,
  upcoming: 15,
  history: 15,
} as const;

/**
 * Placement Readiness (UI §10).
 *
 * UI §10 is explicit: "Do NOT make the score look like a fake scientific measurement." So this is
 * a plain weighted sum of five things the student can see and influence, each capped at a stated
 * target: applications in play, how many got as far as an assessment, preparation progress, how
 * ready the next assessments are, and how recorded rounds went. A part with nothing to measure
 * (no plan yet, fewer than three decided rounds) is set aside and named, not counted as zero, so
 * the weights of the rest are scaled up; an assessment that is coming with nothing prepared does
 * count as zero, because that is the point of it.
 */
export function computeReadiness(inputs: ReadinessInputs): Readiness {
  const parts: { key: keyof typeof WEIGHTS; label: string; value: number; detail: string }[] = [];
  const pending: string[] = [];
  const notes: string[] = [];

  const breadth = Math.min(1, inputs.activeApplications / READINESS_TARGETS.activeApplications);
  const depth = Math.min(1, inputs.reachedAssessment / READINESS_TARGETS.reachedAssessment);
  parts.push({
    key: 'breadth',
    label: 'Applications in play',
    value: Math.round(breadth * 100),
    detail: `${inputs.activeApplications} of ${READINESS_TARGETS.activeApplications} for full marks`,
  });
  parts.push({
    key: 'depth',
    label: 'Reached an assessment',
    value: Math.round(depth * 100),
    detail: `${inputs.reachedAssessment} of ${READINESS_TARGETS.reachedAssessment} for full marks`,
  });

  if (typeof inputs.preparation === 'number') {
    parts.push({
      key: 'preparation',
      label: 'Preparation progress',
      value: Math.round(inputs.preparation),
      detail: `${Math.round(inputs.preparation)}% of the study time your active plans ask for`,
    });
  } else {
    pending.push('Preparation progress');
  }

  if (inputs.upcoming === undefined) {
    pending.push('Upcoming assessments');
  } else if (inputs.upcoming.length === 0) {
    notes.push(
      `Nothing is coming up in the next ${READINESS_UPCOMING_DAYS} days, so upcoming assessments are not counted.`,
    );
  } else {
    const mean = Math.round(
      inputs.upcoming.reduce((total, u) => total + u.progress, 0) / inputs.upcoming.length,
    );
    parts.push({
      key: 'upcoming',
      label: 'Upcoming assessments',
      value: mean,
      detail: inputs.upcoming
        .map(
          (u) =>
            `${u.name} ${u.progress > 0 ? `${Math.round(u.progress)}% ready` : 'not prepared'}`,
        )
        .join(', '),
    });
  }

  if (inputs.rounds && inputs.rounds.decided >= READINESS_MIN_ROUNDS) {
    parts.push({
      key: 'history',
      label: 'Recorded rounds',
      value: Math.round((inputs.rounds.cleared / inputs.rounds.decided) * 100),
      detail: `${inputs.rounds.cleared} of ${inputs.rounds.decided} cleared`,
    });
  } else {
    pending.push('Historical performance');
  }

  const total = parts.reduce((t, p) => t + WEIGHTS[p.key], 0);
  const components = parts.map((p) => ({
    key: p.key,
    label: p.label,
    value: p.value,
    weight: Math.round((WEIGHTS[p.key] / total) * 100),
    detail: p.detail,
  }));
  const score = Math.round(parts.reduce((t, p) => t + (p.value * WEIGHTS[p.key]) / total, 0));
  return { score, components, pendingInputs: pending, notes };
}

/** Funnel step keys in order, for chart axes. */
export const FUNNEL_ORDER: readonly FunnelKey[] = FUNNEL_STEPS.map((s) => s.key);
