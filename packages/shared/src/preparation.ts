import {
  TOPIC_CATEGORIES,
  type ApplicationStage,
  type CalendarEventCategory,
  type TopicCategory,
} from './enums';

/**
 * Preparation (FR-060, FR-061, UI 26).
 *
 * Progress here is *derived*, never typed in: a topic's progress is the study time the student
 * has actually logged on it, against a target they can change. Finishing a preparation task
 * already logs a study session (FR-054), so tasks count too. Nothing in this file touches a
 * database; it is the rules, so the screens and the API cannot disagree about them.
 */

/** The short names UI 26 uses on its bars. */
export const TOPIC_CATEGORY_LABELS: Readonly<Record<TopicCategory, string>> = {
  DSA: 'DSA',
  SQL: 'SQL',
  OOP: 'OOP',
  OPERATING_SYSTEMS: 'OS',
  DBMS: 'DBMS',
  COMPUTER_NETWORKS: 'Networks',
  SYSTEM_DESIGN: 'System design',
  APTITUDE: 'Aptitude',
  PROJECTS: 'Projects',
  BEHAVIOURAL: 'Behavioural',
  DOMAIN_SPECIFIC: 'Domain',
};

/** Minutes of study that count as "ready" for one topic, before the student changes it. */
export const DEFAULT_TARGET_MINUTES: Readonly<Record<TopicCategory, number>> = {
  DSA: 150,
  SQL: 120,
  OOP: 120,
  OPERATING_SYSTEMS: 90,
  DBMS: 90,
  COMPUTER_NETWORKS: 90,
  SYSTEM_DESIGN: 150,
  APTITUDE: 120,
  PROJECTS: 120,
  BEHAVIOURAL: 90,
  DOMAIN_SPECIFIC: 120,
};

export const MIN_TARGET_MINUTES = 15;
export const MAX_TARGET_MINUTES = 3000;

// ---- what kind of round a plan is for ----------------------------------------------------

export const ROUND_KINDS = ['OA', 'TECHNICAL', 'HR', 'GENERAL'] as const;
export type RoundKind = (typeof ROUND_KINDS)[number];

export const ROUND_LABELS: Readonly<Record<RoundKind, string>> = {
  OA: 'Online assessment',
  TECHNICAL: 'Technical interview',
  HR: 'HR interview',
  GENERAL: 'Whole process',
};

/** The topics a plan for each kind of round starts with. The student can add and remove any. */
export const ROUND_CATEGORIES: Readonly<Record<RoundKind, readonly TopicCategory[]>> = {
  OA: ['DSA', 'SQL', 'APTITUDE', 'OOP', 'DBMS'],
  TECHNICAL: ['DSA', 'OOP', 'DBMS', 'OPERATING_SYSTEMS', 'SQL', 'PROJECTS'],
  HR: ['BEHAVIOURAL', 'PROJECTS'],
  GENERAL: ['DSA', 'SQL', 'OOP', 'OPERATING_SYSTEMS', 'DBMS', 'PROJECTS', 'BEHAVIOURAL'],
};

/**
 * How much a category matters for a round, for deciding what to prepare first. A heavier
 * weight puts a gap in it ahead of the same gap in another category.
 */
const PRIORITY_WEIGHT: Readonly<Record<RoundKind, Partial<Record<TopicCategory, number>>>> = {
  OA: { DSA: 3, SQL: 2, APTITUDE: 2 },
  TECHNICAL: { DSA: 3, OOP: 2, DBMS: 2, OPERATING_SYSTEMS: 2, SQL: 2, PROJECTS: 2 },
  HR: { BEHAVIOURAL: 3, PROJECTS: 2 },
  GENERAL: {},
};

/** The round a calendar event or an application's stage is about. */
export function roundKindFor(
  source: { category?: CalendarEventCategory | string | null; stage?: ApplicationStage | null },
  title = '',
): RoundKind {
  if (source.category === 'ONLINE_ASSESSMENT') return 'OA';
  if (source.stage === 'OA_PPT') return 'OA';
  if (source.stage === 'HR_INTERVIEW') return 'HR';
  if (source.stage === 'TECHNICAL_INTERVIEW') return 'TECHNICAL';
  if (source.category === 'INTERVIEW') {
    return /\bhr\b|human resources|behaviou?ral|managerial/i.test(title) ? 'HR' : 'TECHNICAL';
  }
  return 'GENERAL';
}

/** Default checklist for a round (UI 16), with the company named where it helps. */
export function defaultChecklist(round: RoundKind, company: string | null): string[] {
  const at = company ?? 'the company';
  const items: Record<RoundKind, string[]> = {
    OA: [
      'Read the instructions and the format of the assessment',
      'Do two timed practice sets',
      'Check your setup: internet, camera, a quiet room',
      'Go back over the topic you are weakest in',
    ],
    TECHNICAL: [
      `Read what ${at} does and what the role needs`,
      'Prepare a two-minute introduction',
      'Rehearse walking through your best project',
      'Solve three problems out loud',
      'Prepare two questions to ask them',
    ],
    HR: [
      `Prepare why you want to join ${at}`,
      'Prepare your answer to “tell me about yourself”',
      'Prepare an example for a strength and for a weakness',
      'Prepare questions about the team and the role',
    ],
    GENERAL: [
      `Read what ${at} does and what the role needs`,
      'Update your resume and check every line',
      'Do one timed practice set',
      'Prepare a two-minute introduction',
    ],
  };
  return items[round];
}

// ---- progress ---------------------------------------------------------------------------------

export interface TopicStudy {
  topicId: string;
  category: TopicCategory;
  /** Minutes logged on the topic since the plan began. */
  loggedMinutes: number;
  targetMinutes: number;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const safeTarget = (t: number): number => (t >= MIN_TARGET_MINUTES ? t : MIN_TARGET_MINUTES);

/** 0 to 100: the share of the target that has been studied. Studying past the target is still 100. */
export function topicProgress(loggedMinutes: number, targetMinutes: number): number {
  return clamp(Math.round((100 * Math.max(0, loggedMinutes)) / safeTarget(targetMinutes)), 0, 100);
}

/** Minutes still to go to reach the target. */
export const remainingMinutes = (t: Pick<TopicStudy, 'loggedMinutes' | 'targetMinutes'>): number =>
  Math.max(0, safeTarget(t.targetMinutes) - Math.max(0, t.loggedMinutes));

/**
 * The progress of a group of topics: minutes done over minutes asked, so a topic with a
 * bigger target counts for more, and nothing counts for more than its target.
 */
export function groupProgress(topics: readonly TopicStudy[]): number {
  if (topics.length === 0) return 0;
  let done = 0;
  let asked = 0;
  for (const t of topics) {
    const target = safeTarget(t.targetMinutes);
    done += Math.min(Math.max(0, t.loggedMinutes), target);
    asked += target;
  }
  return Math.round((100 * done) / asked);
}

export interface CategoryProgress {
  category: TopicCategory;
  label: string;
  progress: number;
  topics: number;
  loggedMinutes: number;
  targetMinutes: number;
}

/** One bar per category, in the order UI 26 shows them. */
export function categoryProgress(topics: readonly TopicStudy[]): CategoryProgress[] {
  return TOPIC_CATEGORIES.flatMap((category) => {
    const inCategory = topics.filter((t) => t.category === category);
    if (inCategory.length === 0) return [];
    return [
      {
        category,
        label: TOPIC_CATEGORY_LABELS[category],
        progress: groupProgress(inCategory),
        topics: inCategory.length,
        loggedMinutes: inCategory.reduce((s, t) => s + t.loggedMinutes, 0),
        targetMinutes: inCategory.reduce((s, t) => s + safeTarget(t.targetMinutes), 0),
      },
    ];
  });
}

/**
 * Topics across several plans counted once each: where two plans both cover a topic, it keeps
 * the larger target and the larger amount studied, so preparing for two companies does not
 * count a topic twice or hide it.
 */
export function mergeTopics(topics: readonly TopicStudy[]): TopicStudy[] {
  const byTopic = new Map<string, TopicStudy>();
  for (const t of topics) {
    const seen = byTopic.get(t.topicId);
    byTopic.set(
      t.topicId,
      seen
        ? {
            ...seen,
            loggedMinutes: Math.max(seen.loggedMinutes, t.loggedMinutes),
            targetMinutes: Math.max(seen.targetMinutes, t.targetMinutes),
          }
        : { ...t },
    );
  }
  return [...byTopic.values()];
}

// ---- what to do first (UI 26) -------------------------------------------------------------------

export interface Priority {
  category: TopicCategory;
  label: string;
  /** Minutes still to go in this category. */
  remainingMinutes: number;
}

/**
 * The categories to spend time on first for a round: where the most is still undone, weighted
 * by how much the round leans on each. A category with nothing left is not listed, and a round
 * with nothing left to do has no priorities.
 */
export function priorities(topics: readonly TopicStudy[], round: RoundKind, limit = 3): Priority[] {
  const weights = PRIORITY_WEIGHT[round];
  const remaining = new Map<TopicCategory, number>();
  for (const t of topics) {
    remaining.set(t.category, (remaining.get(t.category) ?? 0) + remainingMinutes(t));
  }
  return [...remaining.entries()]
    .filter(([, minutes]) => minutes > 0)
    .map(([category, minutes]) => ({
      category,
      label: TOPIC_CATEGORY_LABELS[category],
      remainingMinutes: minutes,
      score: minutes * (weights[category] ?? 1),
    }))
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map(({ score: _score, ...p }) => p);
}

/** The topics a new plan starts with: the catalogue's topics in the categories its round covers. */
export function templateTopics<T extends { id: string; category: TopicCategory }>(
  catalogue: readonly T[],
  round: RoundKind,
  max = 24,
): T[] {
  const wanted = ROUND_CATEGORIES[round];
  return wanted
    .flatMap((category) => catalogue.filter((t) => t.category === category))
    .slice(0, max);
}

/** "3 days", "today", "tomorrow", "in 2 weeks" for how far off an interview is. */
export function daysAway(startsAt: Date, now: Date = new Date()): string {
  const days = Math.floor(
    (startOfDay(startsAt).getTime() - startOfDay(now).getTime()) / 86_400_000,
  );
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 14) return `${days} days`;
  return `${Math.round(days / 7)} weeks`;
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}
