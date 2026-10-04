import { STAGE_ORDER, TERMINAL_STAGES } from './enums';
import type { ApplicationEventType, ApplicationOutcome, ApplicationStage } from './enums';

/**
 * The application state machine (SRS §3.6, FR-015, NFR-015).
 *
 * Pure functions, no I/O, shared by the API (which enforces it) and the web app
 * (which uses it to decide where a card may be dropped). One definition means the
 * board cannot offer a move the server will refuse.
 *
 * The shape of the rules:
 *   - A normal change moves *forward*. Campus drives and warm introductions skip
 *     stages all the time, so skipping is allowed; there is no required path.
 *   - REJECTED and WITHDRAWN can happen from any live stage.
 *   - Moving *backward*, or out of a terminal stage, is never a normal change.
 *     It is a **correction**: a new event that supersedes an earlier one, with
 *     the original left in place. History is never rewritten.
 */

const RANK = new Map<ApplicationStage, number>(
  // APPLIED and CONTACTED are two ways of reaching the same point (applying
  // through a portal vs. writing to a person), so they share a rank and a
  // student can move between them as a correction rather than a regression.
  STAGE_ORDER.map((stage, index) => [stage, stage === 'CONTACTED' ? index - 1 : index] as const),
);

export function isTerminal(stage: ApplicationStage): boolean {
  return (TERMINAL_STAGES as readonly ApplicationStage[]).includes(stage);
}

export function rankOf(stage: ApplicationStage): number | undefined {
  return RANK.get(stage);
}

export type StageChangeKind = 'FORWARD' | 'EXIT' | 'CORRECTION' | 'NONE';

/**
 * Classifies a requested move.
 *
 * `NONE` means nothing would change. `CORRECTION` is anything that goes
 * backward, leaves a terminal stage, or swaps APPLIED and CONTACTED.
 */
export function classifyChange(from: ApplicationStage, to: ApplicationStage): StageChangeKind {
  if (from === to) return 'NONE';
  if (isTerminal(from)) return 'CORRECTION';
  if (to === 'REJECTED' || to === 'WITHDRAWN') return 'EXIT';

  const fromRank = RANK.get(from);
  const toRank = RANK.get(to);
  if (fromRank === undefined || toRank === undefined) return 'CORRECTION';

  return toRank > fromRank ? 'FORWARD' : 'CORRECTION';
}

export interface StagePlan {
  readonly kind: StageChangeKind;
  /** The event the change must be recorded as (NFR-015). Null when nothing changes. */
  readonly eventType: Extract<ApplicationEventType, 'STAGE_CHANGED' | 'STAGE_CORRECTED'> | null;
  readonly outcome: ApplicationOutcome;
}

/**
 * What recording a move requires. The API calls this before writing, so the
 * event type and the derived outcome always agree with the rules above.
 */
export function planStageChange(from: ApplicationStage, to: ApplicationStage): StagePlan {
  const kind = classifyChange(from, to);
  return {
    kind,
    eventType: kind === 'NONE' ? null : kind === 'CORRECTION' ? 'STAGE_CORRECTED' : 'STAGE_CHANGED',
    outcome: outcomeFor(to),
  };
}

/** The coarse outcome implied by a stage. A cache for the CRM, never the record. */
export function outcomeFor(stage: ApplicationStage): ApplicationOutcome {
  switch (stage) {
    case 'DISCOVERED':
    case 'SAVED':
      return 'PENDING';
    case 'OFFER':
    case 'ACCEPTED':
      return 'OFFER';
    case 'REJECTED':
      return 'REJECTED';
    case 'WITHDRAWN':
      return 'WITHDRAWN';
    default:
      return 'IN_PROGRESS';
  }
}

export interface StageEvent {
  readonly id: string;
  readonly type: ApplicationEventType;
  readonly toStage: ApplicationStage | null;
  readonly occurredAt: Date;
  /** Set on a correction: the event it supersedes. */
  readonly correctsEventId: string | null;
}

/**
 * The current stage, derived from the event stream (NFR-015).
 *
 * `Application.stage` is only a cache; this is the definition. It lets the
 * dashboard's counts be reconciled against events (§12.6) and lets a test prove
 * the cache has not drifted.
 *
 * A superseded event is ignored. Among what remains, the latest `occurredAt`
 * wins, with insertion order breaking ties — a correction recorded a moment
 * after the thing it corrects must win, not lose a coin flip.
 */
export function deriveStage(events: readonly StageEvent[]): ApplicationStage | null {
  const superseded = new Set(events.map((e) => e.correctsEventId).filter(Boolean) as string[]);

  let current: { stage: ApplicationStage; at: number; index: number } | null = null;

  events.forEach((event, index) => {
    if (!event.toStage || superseded.has(event.id)) return;
    const at = event.occurredAt.getTime();
    if (!current || at > current.at || (at === current.at && index > current.index)) {
      current = { stage: event.toStage, at, index };
    }
  });

  return (current as { stage: ApplicationStage } | null)?.stage ?? null;
}

/**
 * The furthest stage an application has reached, from events still in force.
 *
 * Unlike `deriveStage` this ignores *when* events happened and looks only at how
 * far along they were. That matters when events are backdated: the application's
 * own "added" event is stamped with the moment it was created, so by timestamp it
 * can look like the newest thing that ever happened. Restoring a stage after a
 * correction wants "how far did it really get", which this answers.
 */
export function furthestStage(events: readonly StageEvent[]): ApplicationStage | null {
  const superseded = new Set(events.map((e) => e.correctsEventId).filter(Boolean) as string[]);
  let best: { stage: ApplicationStage; rank: number } | null = null;
  for (const event of events) {
    if (!event.toStage || superseded.has(event.id) || isTerminal(event.toStage)) continue;
    const rank = RANK.get(event.toStage);
    if (rank !== undefined && (!best || rank > best.rank)) best = { stage: event.toStage, rank };
  }
  return best?.stage ?? null;
}
