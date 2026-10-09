import type { CategoryProgress, RoundKind, TopicCategory } from '@coldprep/shared';

/** What `GET /preparation/plans/:id` and `GET /preparation/for` return (FR-060, FR-061). */
/** A recorded weakness a topic is on a plan for (FR-064). */
export interface Because {
  weaknessId: string;
  label: string;
  occurrences: number;
  severity: 'MINOR' | 'MODERATE' | 'CRITICAL';
}

export interface PlanTopic {
  progressId: string;
  topicId: string;
  name: string;
  category: TopicCategory;
  categoryLabel: string;
  confidence: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  targetMinutes: number;
  loggedMinutes: number;
  progress: number;
  lastStudiedAt: string | null;
  /** Only on a single plan: the open weaknesses this topic is here for. */
  because?: Because[];
}

export interface ChecklistRow {
  id: string;
  label: string;
  isDone: boolean;
  doneAt: string | null;
}

export type PlanStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';

export interface PlanCompany {
  id: string;
  name: string;
  logoUrl?: string | null;
  domain?: string | null;
}

export interface Plan {
  id: string;
  title: string;
  status: PlanStatus;
  targetDate: string | null;
  roleFocus: string | null;
  notes: string | null;
  isAiSuggested: boolean;
  isDemo: boolean;
  createdAt: string;
  company: PlanCompany | null;
  application: { id: string; title: string; stage: string } | null;
  progress: number;
  categories: CategoryProgress[];
  topics: PlanTopic[];
  checklist: ChecklistRow[];
}

/** A topic the student's weaknesses are about that the plan does not have (FR-064, FR-065). */
export interface PlanAdaptation {
  topicId: string;
  name: string;
  category: string;
  categoryLabel: string;
  targetMinutes: number;
  because: Because[];
}

export interface TaskSuggestionRow {
  key: string;
  source: 'EVENT' | 'WEAKNESS';
  title: string;
  minutes: number;
  reason: string;
  priority: 'MUST_DO' | 'SHOULD_DO' | 'IF_TIME';
  /** Whether a model reworded the reason (and it passed its checks) or the rules wrote it. */
  wording: 'AI' | 'RULES';
}

export interface PlanDetail extends Plan {
  adaptation: PlanAdaptation[];
  recentSessions: {
    id: string;
    minutes: number;
    at: string;
    notes: string | null;
    topic: string | null;
  }[];
}

export interface HubPlan {
  id: string;
  title: string;
  status: PlanStatus;
  progress: number;
  targetDate: string | null;
  company: PlanCompany | null;
  application: { id: string; title: string; stage: string } | null;
  topics: number;
  isDemo: boolean;
}

export interface UpcomingInterview {
  id: string;
  title: string;
  startsAt: string;
  away: string;
  round: RoundKind;
  roundLabel: string;
  company: { id: string; name: string } | null;
  application: { id: string; title: string } | null;
  planId: string | null;
  priorities: { category: TopicCategory; label: string; remainingMinutes: number }[];
  progress: number;
}

export interface Hub {
  overall: number;
  categories: CategoryProgress[];
  weekMinutes: number;
  plans: HubPlan[];
  upcoming: UpcomingInterview[];
}

export interface CatalogueTopic {
  id: string;
  slug: string;
  name: string;
  category: TopicCategory;
  categoryLabel: string;
}

export const CONFIDENCE_LABELS = {
  LOW: 'Shaky',
  MEDIUM: 'Getting there',
  HIGH: 'Confident',
} as const;

export const STATUS_LABELS: Record<PlanStatus, string> = {
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  COMPLETED: 'Done',
  ARCHIVED: 'Archived',
};
