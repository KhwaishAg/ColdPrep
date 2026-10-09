import type {
  ApplicationStage,
  AssessmentType,
  CalendarEventCategory,
  ConfidenceRating,
  StageOutcome,
  WeaknessSeverity,
} from './enums';
import type { StatusDescriptor } from './labels';

/**
 * Placement Memory (FR-062, FR-063, UI 27).
 *
 * What was asked, what went wrong, what was learned. Everything in a record is the student's
 * own account, so nothing here guesses: weaknesses are written down by the student and only
 * *counted* across rounds, by the words of their label. This file is the rules, with no
 * database in it, so the API and the screens cannot disagree about them.
 */

export const ASSESSMENT_TYPE_LABELS: Readonly<Record<AssessmentType, string>> = {
  ONLINE_ASSESSMENT: 'Online assessment',
  TECHNICAL_INTERVIEW: 'Technical interview',
  HR_INTERVIEW: 'HR interview',
  MANAGERIAL_INTERVIEW: 'Managerial interview',
  GROUP_DISCUSSION: 'Group discussion',
  TAKE_HOME: 'Take-home task',
};

export const CONFIDENCE_RATING_LABELS: Readonly<Record<ConfidenceRating, string>> = {
  LOW: 'Not confident',
  MEDIUM: 'Fairly confident',
  HIGH: 'Confident',
};

export const ROUND_OUTCOME_LABELS: Readonly<Record<StageOutcome, string>> = {
  PENDING: 'Waiting to hear',
  CLEARED: 'Cleared',
  NOT_CLEARED: 'Not cleared',
  WAITLISTED: 'Waitlisted',
  SKIPPED: 'Skipped',
};

/** Colour never carries severity alone (UI 46): each has a label and an icon too. */
export const SEVERITY_STATUS: Readonly<Record<WeaknessSeverity, StatusDescriptor>> = {
  MINOR: {
    label: 'Minor',
    icon: 'Minus',
    tone: 'neutral',
    hint: 'Worth a look when there is time',
  },
  MODERATE: {
    label: 'Moderate',
    icon: 'CircleDot',
    tone: 'warning',
    hint: 'Cost you in a round, or is likely to',
  },
  CRITICAL: {
    label: 'Critical',
    icon: 'Flame',
    tone: 'danger',
    hint: 'Work on this before the next round',
  },
};

const SEVERITY_RANK: Readonly<Record<WeaknessSeverity, number>> = {
  CRITICAL: 3,
  MODERATE: 2,
  MINOR: 1,
};

// ---- recognising the same weakness -----------------------------------------------------

const FILLER = new Set([
  'a',
  'an',
  'and',
  'at',
  'for',
  'in',
  'is',
  'my',
  'of',
  'on',
  'the',
  'to',
  'with',
  'i',
  'was',
]);

/**
 * What makes two weakness labels the same. Case, punctuation, filler words, a trailing plural
 * "s" and word order are ignored, so "System design explanation" and "Explanation of system
 * design" are one weakness, while a different word ("system design basics") is a different one.
 * It is deliberately plain: a wrong merge hides a pattern, a missed merge only shows it twice,
 * and the student can always edit a label.
 */
export function weaknessKey(label: string): string {
  const words = label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((w) => w && !FILLER.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return [...new Set(words)].sort().join(' ');
}

/** Why a weakness is on record: one entry per round (or one for a direct note). */
export interface WeaknessEvidence {
  /** The round this came from; null when it was written down directly. */
  assessmentId: string | null;
  /** The round's title as it was, kept as text if the round is later deleted. */
  round: string;
  at: string;
  /** True once the round it came from has been deleted. */
  roundDeleted?: boolean;
}

/** Adds a round to a weakness's evidence, once: recording the same round twice is not a repeat. */
export function addEvidence(
  evidence: readonly WeaknessEvidence[],
  entry: WeaknessEvidence,
): WeaknessEvidence[] {
  if (entry.assessmentId && evidence.some((e) => e.assessmentId === entry.assessmentId)) {
    return [...evidence];
  }
  return [...evidence, entry];
}

/** How many times a weakness has come up: the rounds still on record behind it. */
export const occurrencesOf = (evidence: readonly WeaknessEvidence[]): number =>
  evidence.filter((e) => !e.roundDeleted).length;

/** Repeated first, then the most serious, then the most recent: what to work on, in order. */
export function rankWeaknesses<
  T extends { occurrences: number; severity: WeaknessSeverity; lastSeenAt: string | Date },
>(weaknesses: readonly T[]): T[] {
  return [...weaknesses].sort(
    (a, b) =>
      b.occurrences - a.occurrences ||
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
  );
}

/** A weakness that has come up more than once is a pattern, not a bad day (FR-063). */
export const isRepeated = (occurrences: number): boolean => occurrences >= 2;

// ---- rounds to record ----------------------------------------------------------------------

/** What kind of round a calendar event was, for pre-filling the record. */
export function assessmentTypeFor(
  event: { category: CalendarEventCategory | string; title?: string | null },
  stage?: ApplicationStage | null,
): AssessmentType {
  if (event.category === 'ONLINE_ASSESSMENT') return 'ONLINE_ASSESSMENT';
  const title = event.title ?? '';
  if (/group discussion|\bgd\b/i.test(title)) return 'GROUP_DISCUSSION';
  if (/take[- ]?home|assignment/i.test(title)) return 'TAKE_HOME';
  if (/\bhr\b|human resources|behaviou?ral/i.test(title) || stage === 'HR_INTERVIEW') {
    return 'HR_INTERVIEW';
  }
  if (/managerial|manager/i.test(title)) return 'MANAGERIAL_INTERVIEW';
  return 'TECHNICAL_INTERVIEW';
}

/** How long after an event ends the prompt keeps asking, and how far back it looks. */
export const RECORD_PROMPT_DAYS = 14;

/** The title of a round on a card: "Amazon technical interview". */
export function roundTitle(company: string, type: AssessmentType): string {
  return `${company} ${ASSESSMENT_TYPE_LABELS[type].toLowerCase()}`;
}
