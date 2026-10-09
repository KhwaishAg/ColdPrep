import type { TaskPriority, TopicCategory, WeaknessSeverity } from './enums';
import { weaknessKey } from './memory';
import {
  DEFAULT_TARGET_MINUTES,
  ROUND_CATEGORIES,
  TOPIC_CATEGORY_LABELS,
  type RoundKind,
} from './preparation';

/**
 * Adaptive plans (FR-064, FR-065): what the student's own recorded weaknesses change about their
 * preparation, and what to suggest doing today.
 *
 * Nothing here is a model's opinion. A weakness is tied to a topic by the topic the student gave
 * it or by words it shares with the topic's name, a plan is shaped by those ties, and a suggested
 * task says which weakness or interview it came from, so any of it can be checked and any of it
 * can be declined. No database, so the API and the screens cannot disagree about it.
 */

export interface CatalogueEntry {
  id: string;
  name: string;
  slug: string;
  category: TopicCategory;
}

export interface AdaptiveWeakness {
  id: string;
  label: string;
  severity: WeaknessSeverity;
  /** Rounds still on record behind it. */
  occurrences: number;
  lastSeenAt: string | Date;
  /** The topic the student gave it, if they did. */
  topicId: string | null;
  resolved: boolean;
}

// ---- tying a weakness to topics ---------------------------------------------------------------

/** Words too general to tie a weakness to a topic on their own ("explanation", "time"). */
const GENERIC = new Set([
  'basic',
  'concept',
  'design',
  'explanation',
  'management',
  'problem',
  'pressure',
  'question',
  'skill',
  'speed',
  'time',
  'understanding',
  'answer',
  'nervous',
  'confidence',
  'clear',
  'clearly',
  'under',
]);

/** Phrases that mean a whole category, for a weakness that names no particular topic. */
const CATEGORY_WORDS: Readonly<Record<TopicCategory, readonly string[]>> = {
  DSA: ['dsa', 'algorithm', 'data structure', 'leetcode', 'coding'],
  SQL: ['sql', 'query'],
  OOP: ['oop', 'object oriented'],
  OPERATING_SYSTEMS: ['os', 'operating system', 'deadlock', 'thread', 'process'],
  DBMS: ['dbms', 'database', 'normalisation', 'normalization', 'transaction'],
  COMPUTER_NETWORKS: ['network', 'tcp', 'http'],
  SYSTEM_DESIGN: ['system design', 'scalability', 'architecture'],
  APTITUDE: ['aptitude', 'quant', 'reasoning'],
  PROJECTS: ['project'],
  BEHAVIOURAL: ['behaviour', 'behavioural', 'behavioral', 'hr', 'introduction', 'storytelling'],
  DOMAIN_SPECIFIC: ['domain'],
};

const tokens = (text: string): string[] => weaknessKey(text).split(' ').filter(Boolean);

export interface WeaknessMatch {
  /** Topics it is tied to, by the student's own choice or by shared words. */
  topicIds: string[];
  /** Categories it is tied to, when it names a whole area rather than a topic. */
  categories: TopicCategory[];
  how: 'TOPIC' | 'WORDS' | 'CATEGORY' | 'NONE';
}

/** Which topics, or which category, a weakness is about. */
export function matchWeakness(
  weakness: Pick<AdaptiveWeakness, 'label' | 'topicId'>,
  catalogue: readonly CatalogueEntry[],
): WeaknessMatch {
  if (weakness.topicId && catalogue.some((t) => t.id === weakness.topicId)) {
    return { topicIds: [weakness.topicId], categories: [], how: 'TOPIC' };
  }
  const words = new Set(tokens(weakness.label));
  const topicIds = catalogue
    .filter((t) =>
      tokens(`${t.name} ${t.slug.replace(/-/g, ' ')}`).some((w) => words.has(w) && !GENERIC.has(w)),
    )
    .map((t) => t.id);
  if (topicIds.length > 0) return { topicIds, categories: [], how: 'WORDS' };

  const categories = (Object.keys(CATEGORY_WORDS) as TopicCategory[]).filter((category) =>
    [...CATEGORY_WORDS[category], TOPIC_CATEGORY_LABELS[category].toLowerCase()].some((phrase) => {
      const need = tokens(phrase);
      return need.length > 0 && need.every((w) => words.has(w));
    }),
  );
  return categories.length > 0
    ? { topicIds: [], categories, how: 'CATEGORY' }
    : { topicIds: [], categories: [], how: 'NONE' };
}

const SEVERITY_FACTOR: Readonly<Record<WeaknessSeverity, number>> = {
  MINOR: 1,
  MODERATE: 2,
  CRITICAL: 3,
};

/** How much a weakness should pull on a plan: the more serious and the more often, the more. */
export function weaknessWeight(w: Pick<AdaptiveWeakness, 'severity' | 'occurrences' | 'resolved'>) {
  if (w.resolved) return 0;
  return SEVERITY_FACTOR[w.severity] * Math.min(3, Math.max(1, w.occurrences));
}

// ---- shaping a plan ---------------------------------------------------------------------------

/** Each unit of weight adds this much to a topic's target, up to doubling it. */
const BOOST_PER_WEIGHT = 0.15;
const MAX_EXTRA_TOPICS = 4;

const roundTo5 = (n: number): number => Math.round(n / 5) * 5;

export interface PlanTopicPlan {
  topicId: string;
  targetMinutes: number;
  /** Weaknesses behind a raised target or an added topic. */
  weaknessIds: string[];
  /** Not in the round's usual topics: added because of a weakness. */
  added: boolean;
}

/**
 * The topics a new plan starts with once the student's weaknesses are taken into account. The
 * round's usual topics stay; a topic a weakness is about gets a larger target in proportion to
 * how serious and how repeated it is, and a topic the round does not usually cover is added (at
 * most four) when a weakness is about it and the round could call for it.
 */
export function adaptTopics(args: {
  template: readonly CatalogueEntry[];
  catalogue: readonly CatalogueEntry[];
  weaknesses: readonly AdaptiveWeakness[];
  round: RoundKind;
}): { topics: PlanTopicPlan[]; adapted: boolean } {
  const { template, catalogue, weaknesses, round } = args;
  const inTemplate = new Set(template.map((t) => t.id));
  const allowed = (c: TopicCategory): boolean =>
    round === 'GENERAL' || ROUND_CATEGORIES[round].includes(c);

  const weight = new Map<string, number>();
  const reasons = new Map<string, string[]>();
  const note = (topicId: string, w: AdaptiveWeakness): void => {
    weight.set(topicId, (weight.get(topicId) ?? 0) + weaknessWeight(w));
    reasons.set(topicId, [...(reasons.get(topicId) ?? []), w.id]);
  };

  for (const w of weaknesses) {
    if (weaknessWeight(w) === 0) continue;
    const match = matchWeakness(w, catalogue);
    for (const id of match.topicIds) {
      const topic = catalogue.find((t) => t.id === id);
      if (topic && (inTemplate.has(id) || allowed(topic.category))) note(id, w);
    }
    for (const category of match.categories) {
      if (!allowed(category)) continue;
      const inCategory = catalogue.filter((t) => t.category === category);
      const present = inCategory.filter((t) => inTemplate.has(t.id));
      for (const t of present.length > 0 ? present : inCategory.slice(0, 2)) note(t.id, w);
    }
  }

  const extras = [...weight.entries()]
    .filter(([id]) => !inTemplate.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_EXTRA_TOPICS)
    .map(([id]) => id);
  const keep = new Set([...inTemplate, ...extras]);

  const topics = [...template.map((t) => t.id), ...extras].map((id): PlanTopicPlan => {
    const topic = catalogue.find((t) => t.id === id) as CatalogueEntry;
    const base = DEFAULT_TARGET_MINUTES[topic.category];
    const pull = keep.has(id) ? (weight.get(id) ?? 0) : 0;
    return {
      topicId: id,
      targetMinutes: pull > 0 ? roundTo5(base * (1 + Math.min(1, pull * BOOST_PER_WEIGHT))) : base,
      weaknessIds: pull > 0 ? (reasons.get(id) ?? []) : [],
      added: !inTemplate.has(id),
    };
  });
  return { topics, adapted: topics.some((t) => t.weaknessIds.length > 0) };
}

export interface Because {
  weaknessId: string;
  label: string;
  occurrences: number;
  severity: WeaknessSeverity;
}

/** The open weaknesses a topic is tied to, for "because" notes on a plan. */
export function becauseOf(
  topicId: string,
  weaknesses: readonly AdaptiveWeakness[],
  catalogue: readonly CatalogueEntry[],
): Because[] {
  const topic = catalogue.find((t) => t.id === topicId);
  if (!topic) return [];
  return weaknesses
    .filter((w) => weaknessWeight(w) > 0)
    .filter((w) => {
      const m = matchWeakness(w, catalogue);
      return m.topicIds.includes(topicId) || m.categories.includes(topic.category);
    })
    .map((w) => ({
      weaknessId: w.id,
      label: w.label,
      occurrences: w.occurrences,
      severity: w.severity,
    }));
}

/** Topics an existing plan does not have but the student's weaknesses are about. */
export function missingForWeaknesses(args: {
  have: readonly string[];
  catalogue: readonly CatalogueEntry[];
  weaknesses: readonly AdaptiveWeakness[];
  limit?: number;
}): { topic: CatalogueEntry; targetMinutes: number; because: Because[] }[] {
  const { have, catalogue, weaknesses, limit = 6 } = args;
  const haveSet = new Set(have);
  const found = new Map<string, { topic: CatalogueEntry; weight: number; because: Because[] }>();
  for (const w of weaknesses) {
    const wt = weaknessWeight(w);
    if (wt === 0) continue;
    const match = matchWeakness(w, catalogue);
    const ids =
      match.topicIds.length > 0
        ? match.topicIds
        : match.categories.flatMap((c) =>
            catalogue
              .filter((t) => t.category === c)
              .slice(0, 2)
              .map((t) => t.id),
          );
    for (const id of ids) {
      if (haveSet.has(id)) continue;
      const topic = catalogue.find((t) => t.id === id);
      if (!topic) continue;
      const seen = found.get(id) ?? { topic, weight: 0, because: [] };
      seen.weight += wt;
      seen.because.push({
        weaknessId: w.id,
        label: w.label,
        occurrences: w.occurrences,
        severity: w.severity,
      });
      found.set(id, seen);
    }
  }
  return [...found.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .map((f) => ({
      topic: f.topic,
      targetMinutes: roundTo5(
        DEFAULT_TARGET_MINUTES[f.topic.category] * (1 + Math.min(1, f.weight * BOOST_PER_WEIGHT)),
      ),
      because: f.because,
    }));
}

// ---- what to do today ---------------------------------------------------------------------------

export interface TaskSuggestion {
  /** Identifies what it came from, so an answer to it is remembered. */
  key: string;
  source: 'EVENT' | 'WEAKNESS';
  title: string;
  minutes: number;
  /** Why it is suggested, in words that name the interview or the weakness. */
  reason: string;
  /** What the reason rests on, line by line: the only things a model may put in its wording. */
  facts: string[];
  priority: TaskPriority;
  topicId: string | null;
  /** For a weakness: how often it had come up when this was suggested. */
  atOccurrences: number;
}

export interface SuggestionInterview {
  eventId: string;
  company: string | null;
  roundLabel: string;
  startsAt: Date;
  away: string;
  priorities: { category: TopicCategory; label: string; remainingMinutes: number }[];
}

export interface SuggestionResponseRow {
  response: string;
  atOccurrences: number;
}

const DAY = 86_400_000;
export const SUGGESTION_LIMIT = 3;
const SEVERITY_MINUTES: Readonly<Record<WeaknessSeverity, number>> = {
  MINOR: 30,
  MODERATE: 45,
  CRITICAL: 60,
};
const SEVERITY_PRIORITY: Readonly<Record<WeaknessSeverity, TaskPriority>> = {
  MINOR: 'IF_TIME',
  MODERATE: 'SHOULD_DO',
  CRITICAL: 'MUST_DO',
};

const minutesText = (m: number): string =>
  m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;

/**
 * Up to three things worth doing today, each with its reason: the next interviews first, studying
 * what is most undone for them, then the weaknesses that have come up most. A suggestion the
 * student has already answered is not made again, and a weakness comes back after being dismissed
 * only if it has come up since. Nothing becomes a task until the student takes it.
 */
export function suggestTasks(args: {
  now: Date;
  interviews: readonly SuggestionInterview[];
  weaknesses: readonly AdaptiveWeakness[];
  catalogue: readonly CatalogueEntry[];
  responses: ReadonlyMap<string, SuggestionResponseRow>;
  /** Titles of tasks still open, compared without regard to case. */
  openTaskTitles: ReadonlySet<string>;
  limit?: number;
}): TaskSuggestion[] {
  const { now, interviews, weaknesses, catalogue, responses, openTaskTitles } = args;
  const limit = args.limit ?? SUGGESTION_LIMIT;
  const taken = (title: string): boolean => openTaskTitles.has(title.toLowerCase());
  const out: TaskSuggestion[] = [];

  const soon = [...interviews]
    .filter((i) => i.startsAt.getTime() - now.getTime() <= 7 * DAY && i.priorities.length > 0)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, 2);
  for (const i of soon) {
    const top = i.priorities[0];
    if (!top) continue;
    const key = `event:${i.eventId}:${top.category}`;
    const title = `Study ${top.label} for ${i.company ?? i.roundLabel.toLowerCase()}`;
    if (responses.has(key) || taken(title)) continue;
    const daysLeft = Math.max(1, Math.ceil((i.startsAt.getTime() - now.getTime()) / DAY));
    out.push({
      key,
      source: 'EVENT',
      title,
      minutes: Math.min(60, Math.max(20, roundTo5(top.remainingMinutes / daysLeft))),
      reason: `${i.company ? `${i.company} ` : ''}${i.roundLabel.toLowerCase()} is ${i.away.toLowerCase()}, and ${top.label} has the most still to do for it (${minutesText(top.remainingMinutes)} left).`,
      facts: [
        `${i.company ? `${i.company} ` : ''}${i.roundLabel.toLowerCase()} is ${i.away.toLowerCase()}`,
        `${top.label} has ${minutesText(top.remainingMinutes)} still to do for it`,
      ],
      priority: daysLeft <= 2 ? 'MUST_DO' : 'SHOULD_DO',
      topicId: null,
      atOccurrences: 0,
    });
  }

  const ranked = weaknesses
    .filter((w) => weaknessWeight(w) > 0)
    .sort(
      (a, b) =>
        weaknessWeight(b) - weaknessWeight(a) ||
        new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
    );
  for (const w of ranked) {
    const key = `weakness:${w.id}`;
    const seen = responses.get(key);
    // A dismissal holds until the weakness comes up again.
    if (seen && w.occurrences <= seen.atOccurrences) continue;
    const title = `Practise: ${w.label}`;
    if (taken(title)) continue;
    const match = matchWeakness(w, catalogue);
    const related = match.topicIds[0] ? catalogue.find((t) => t.id === match.topicIds[0]) : null;
    out.push({
      key,
      source: 'WEAKNESS',
      title,
      minutes: SEVERITY_MINUTES[w.severity],
      reason: `You noted this in ${w.occurrences} round${w.occurrences === 1 ? '' : 's'}, most recently on ${new Date(w.lastSeenAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.${related ? ` It is about ${related.name}.` : ''}`,
      facts: [
        `You noted "${w.label}" as a weakness`,
        `It came up in ${w.occurrences} round${w.occurrences === 1 ? '' : 's'}`,
        `Its severity is ${w.severity.toLowerCase()}`,
        ...(related ? [`It is about ${related.name}`] : []),
      ],
      priority: SEVERITY_PRIORITY[w.severity],
      topicId: related?.id ?? null,
      atOccurrences: w.occurrences,
    });
  }
  return out.slice(0, limit);
}

// ---- model wording (FR-064) --------------------------------------------------------------------

/** What a model is asked to reword: a suggestion and the facts it rests on. */
export interface WordingItem {
  key: string;
  title: string;
  facts: string[];
}

const WORDING_MIN = 20;
const WORDING_MAX = 260;
/** Words that may begin a sentence or address the student without being in the facts. */
const WORDING_OK = new Set(['You', 'Your', 'I']);
const SPELLED_NUMBERS =
  /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|fifty|hundred|dozen|twice|thrice)\b/g;

/**
 * Whether a model's sentence can be shown. It may say the facts differently, but it may not add
 * to them: no number, no capitalised name and no quoted phrase that is not in the facts, no
 * link or address, and a plain length. Anything that fails is dropped and the rules' own
 * sentence is used, so a wrong reason is never shown.
 */
export function wordingHolds(text: string, facts: readonly string[]): boolean {
  const t = text.trim();
  if (t.length < WORDING_MIN || t.length > WORDING_MAX) return false;
  if (/https?:|www\.|@/i.test(t)) return false;
  const known = facts.join('\n');
  for (const n of t.match(/\d+/g) ?? []) {
    if (!new RegExp(`(^|\\D)${n}(\\D|$)`).test(known)) return false;
  }
  // A number spelled out is a number too.
  const spelled = t.toLowerCase().match(SPELLED_NUMBERS) ?? [];
  if (spelled.some((n) => !known.toLowerCase().includes(n))) return false;
  for (const q of t.match(/[“"]([^”"]+)[”"]/g) ?? []) {
    if (!known.includes(q.slice(1, -1))) return false;
  }
  // A capitalised word in the middle of a sentence is a name, and has to be one the facts used.
  const words = t.split(/(?<=[.!?])\s+/).flatMap((sentence) => sentence.split(/\s+/).slice(1));
  for (const raw of words) {
    const word = raw.replace(/[^\p{L}\p{N}&+#.-]/gu, '');
    if (/^\p{Lu}/u.test(word) && !WORDING_OK.has(word) && !known.includes(word)) return false;
  }
  return true;
}

/** A short fingerprint of what a suggestion rests on, so a wording is used only while it holds. */
export function wordingHash(item: Pick<WordingItem, 'title' | 'facts'>): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify([item.title, item.facts])) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
