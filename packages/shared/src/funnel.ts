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
}

export interface Readiness {
  /** 0-100. Only ever shown with its breakdown. */
  readonly score: number;
  readonly components: readonly { key: string; label: string; value: number; detail: string }[];
  /** Inputs the spec names that are not tracked yet, so the UI can say so rather than pretend. */
  readonly pendingInputs: readonly string[];
}

/** What counts as "full marks" for each part. Stated in the UI, never hidden. */
export const READINESS_TARGETS = { activeApplications: 10, reachedAssessment: 4 } as const;

/**
 * Placement Readiness (UI §10).
 *
 * UI §10 is explicit: "Do NOT make the score look like a fake scientific
 * measurement." So this is a plain, explainable sum of two things the student can
 * see and influence — how many applications are in play, and how many got as far
 * as an assessment — each capped at a stated target. The spec's other inputs
 * (preparation progress, upcoming assessments, historical performance) do not
 * exist until steps 5.1 to 5.3, and are reported as `pendingInputs` instead of
 * being folded in as zeros that quietly drag the number down.
 */
export function computeReadiness(inputs: ReadinessInputs): Readiness {
  const breadth = Math.min(1, inputs.activeApplications / READINESS_TARGETS.activeApplications);
  const depth = Math.min(1, inputs.reachedAssessment / READINESS_TARGETS.reachedAssessment);

  return {
    score: Math.round((breadth * 0.5 + depth * 0.5) * 100),
    components: [
      {
        key: 'breadth',
        label: 'Applications in play',
        value: Math.round(breadth * 100),
        detail: `${inputs.activeApplications} of ${READINESS_TARGETS.activeApplications} for full marks`,
      },
      {
        key: 'depth',
        label: 'Reached an assessment',
        value: Math.round(depth * 100),
        detail: `${inputs.reachedAssessment} of ${READINESS_TARGETS.reachedAssessment} for full marks`,
      },
    ],
    pendingInputs: ['Preparation progress', 'Upcoming assessments', 'Historical performance'],
  };
}

/** Funnel step keys in order, for chart axes. */
export const FUNNEL_ORDER: readonly FunnelKey[] = FUNNEL_STEPS.map((s) => s.key);
