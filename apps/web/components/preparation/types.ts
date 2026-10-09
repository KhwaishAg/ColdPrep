import type { CategoryProgress, RoundKind, TopicCategory } from '@coldprep/shared';

/** What `GET /preparation/plans/:id` and `GET /preparation/for` return (FR-060, FR-061). */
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

export interface PlanDetail extends Plan {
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
