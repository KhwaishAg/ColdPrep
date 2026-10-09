import type {
  AssessmentType,
  ConfidenceRating,
  StageOutcome,
  WeaknessEvidence,
  WeaknessSeverity,
} from '@coldprep/shared';

/** What `GET /memory` and friends return (FR-062, FR-063). */
export interface RoundQuestion {
  id: string;
  text: string;
  answerNotes: string | null;
  difficulty: string | null;
  wasSolved: boolean | null;
  topic: { id: string; name: string } | null;
}

export interface RoundWeakness {
  id: string;
  label: string;
  severity: WeaknessSeverity;
  occurrences: number;
  repeated: boolean;
}

export interface Round {
  id: string;
  title: string;
  type: AssessmentType;
  typeLabel: string;
  occurredAt: string;
  durationMinutes: number | null;
  confidence: ConfidenceRating | null;
  outcome: StageOutcome;
  platform: string | null;
  notes: string | null;
  mistakes: string | null;
  isDemo: boolean;
  calendarEventId: string | null;
  company: { id: string; name: string; logoUrl: string | null };
  application: { id: string; title: string; stage: string };
  questions: RoundQuestion[];
  lessons: { id: string; text: string }[];
  weaknesses: RoundWeakness[];
}

export interface Weakness {
  id: string;
  label: string;
  severity: WeaknessSeverity;
  occurrences: number;
  repeated: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  topic: { id: string; name: string } | null;
  evidence: WeaknessEvidence[];
  isDemo: boolean;
}

export interface DueRound {
  eventId: string;
  title: string;
  type: AssessmentType;
  typeLabel: string;
  startsAt: string;
  company: { id: string; name: string };
  application: { id: string; title: string };
}

export interface MemoryOverview {
  rounds: Round[];
  weaknesses: Weakness[];
  due: DueRound[];
  stats: { rounds: number; questions: number; repeated: number };
}

/** A round dialog opens for a new record (maybe prefilled from an event), or to edit one. */
export interface RoundDialogTarget {
  round?: Round;
  applicationId?: string;
  type?: AssessmentType;
  occurredAt?: string;
  calendarEventId?: string;
  outcome?: StageOutcome;
}

/** An `<input type="datetime-local">` value for a stored time, in the student's own zone. */
export function localDateTimeInput(iso: string | Date): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** One non-empty trimmed line per entry. */
export const lines = (value: string): string[] =>
  value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
