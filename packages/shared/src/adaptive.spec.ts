import { describe, expect, it } from 'vitest';
import {
  adaptTopics,
  becauseOf,
  matchWeakness,
  missingForWeaknesses,
  suggestTasks,
  weaknessWeight,
  type AdaptiveWeakness,
  type CatalogueEntry,
  type SuggestionInterview,
} from './adaptive';
import { DEFAULT_TARGET_MINUTES } from './preparation';
import { computeReadiness } from './funnel';

const topic = (
  id: string,
  name: string,
  category: CatalogueEntry['category'],
  slug = name.toLowerCase().replace(/[^a-z]+/g, '-'),
): CatalogueEntry => ({ id, name, slug, category });

const CATALOGUE: CatalogueEntry[] = [
  topic('arrays', 'Arrays & strings', 'DSA'),
  topic('graphs', 'Graphs', 'DSA'),
  topic('dp', 'Dynamic programming', 'DSA'),
  topic('joins', 'Joins & subqueries', 'SQL'),
  topic('scaling', 'Scaling, caching & queues', 'SYSTEM_DESIGN'),
  topic('lld', 'Low-level design', 'SYSTEM_DESIGN'),
  topic('stories', 'Telling your story', 'BEHAVIOURAL'),
  topic('deadlocks', 'Processes & deadlocks', 'OPERATING_SYSTEMS'),
];

const w = (over: Partial<AdaptiveWeakness> & { label: string }): AdaptiveWeakness => ({
  id: over.label,
  severity: 'MODERATE',
  occurrences: 1,
  lastSeenAt: '2026-10-01T00:00:00.000Z',
  topicId: null,
  resolved: false,
  ...over,
});

describe('tying a weakness to topics', () => {
  it('uses the topic the student gave it, whatever the words', () => {
    expect(matchWeakness(w({ label: 'Nerves', topicId: 'dp' }), CATALOGUE)).toMatchObject({
      topicIds: ['dp'],
      how: 'TOPIC',
    });
  });

  it('uses words it shares with a topic’s name, ignoring plurals and case', () => {
    expect(matchWeakness(w({ label: 'GRAPH traversal' }), CATALOGUE)).toMatchObject({
      topicIds: ['graphs'],
      how: 'WORDS',
    });
    expect(matchWeakness(w({ label: 'Writing joins' }), CATALOGUE).topicIds).toEqual(['joins']);
  });

  it('does not tie a weakness to a topic on a general word alone', () => {
    // "design" is in "Low-level design", but it is too general to count by itself.
    const m = matchWeakness(w({ label: 'Explanation of design' }), CATALOGUE);
    expect(m.topicIds).toEqual([]);
    expect(matchWeakness(w({ label: 'Time management in OA' }), CATALOGUE).how).toBe('NONE');
  });

  it('falls back to a whole category when the label names one', () => {
    expect(matchWeakness(w({ label: 'System design explanation' }), CATALOGUE)).toMatchObject({
      topicIds: [],
      categories: ['SYSTEM_DESIGN'],
      how: 'CATEGORY',
    });
    expect(matchWeakness(w({ label: 'OS deadlock handling' }), CATALOGUE).topicIds).toEqual([
      'deadlocks',
    ]);
  });
});

describe('how hard a weakness pulls', () => {
  it('grows with how serious and how repeated it is, and stops at three repeats', () => {
    const base = { severity: 'MINOR' as const, occurrences: 1, resolved: false };
    expect(weaknessWeight(base)).toBe(1);
    expect(weaknessWeight({ ...base, severity: 'CRITICAL', occurrences: 2 })).toBe(6);
    expect(weaknessWeight({ ...base, severity: 'CRITICAL', occurrences: 9 })).toBe(9);
  });

  it('is nothing once resolved, and at least one for a weakness whose rounds were deleted', () => {
    expect(weaknessWeight({ severity: 'CRITICAL', occurrences: 3, resolved: true })).toBe(0);
    expect(weaknessWeight({ severity: 'MINOR', occurrences: 0, resolved: false })).toBe(1);
  });
});

describe('shaping a plan', () => {
  const template = CATALOGUE.filter((t) => t.category === 'DSA' || t.category === 'SQL');

  it('is the round’s own topics when there is nothing recorded', () => {
    const r = adaptTopics({ template, catalogue: CATALOGUE, weaknesses: [], round: 'TECHNICAL' });
    expect(r.adapted).toBe(false);
    expect(r.topics.map((t) => t.targetMinutes)).toEqual(
      template.map((t) => DEFAULT_TARGET_MINUTES[t.category]),
    );
  });

  it('raises the target of the topic a weakness is about, by how serious and repeated it is', () => {
    const r = adaptTopics({
      template,
      catalogue: CATALOGUE,
      weaknesses: [w({ label: 'Graph traversal', severity: 'CRITICAL', occurrences: 2 })],
      round: 'TECHNICAL',
    });
    expect(r.adapted).toBe(true);
    expect(r.topics.find((t) => t.topicId === 'graphs')).toMatchObject({
      targetMinutes: 285,
      weaknessIds: ['Graph traversal'],
      added: false,
    });
    expect(r.topics.find((t) => t.topicId === 'arrays')!.targetMinutes).toBe(150);
  });

  it('never more than doubles a target, however much pulls on it', () => {
    const r = adaptTopics({
      template,
      catalogue: CATALOGUE,
      weaknesses: [
        w({ label: 'Graph traversal', severity: 'CRITICAL', occurrences: 3 }),
        w({ label: 'Graphs again', severity: 'CRITICAL', occurrences: 3 }),
      ],
      round: 'TECHNICAL',
    });
    expect(r.topics.find((t) => t.topicId === 'graphs')!.targetMinutes).toBe(300);
  });

  it('adds a topic the round does not cover only when the round could call for it', () => {
    const weak = [w({ label: 'System design explanation', severity: 'CRITICAL' })];
    const general = adaptTopics({
      template,
      catalogue: CATALOGUE,
      weaknesses: weak,
      round: 'GENERAL',
    });
    expect(general.topics.filter((t) => t.added).map((t) => t.topicId)).toEqual(['scaling', 'lld']);
    const hr = adaptTopics({
      template: [CATALOGUE[6]!],
      catalogue: CATALOGUE,
      weaknesses: weak,
      round: 'HR',
    });
    expect(hr.topics.map((t) => t.topicId)).toEqual(['stories']);
    expect(hr.adapted).toBe(false);
  });

  it('ignores a resolved weakness', () => {
    const r = adaptTopics({
      template,
      catalogue: CATALOGUE,
      weaknesses: [w({ label: 'Graph traversal', severity: 'CRITICAL', resolved: true })],
      round: 'TECHNICAL',
    });
    expect(r.adapted).toBe(false);
  });

  it('adds at most four extra topics', () => {
    const many = Array.from({ length: 8 }, (_, i) => topic(`x${i}`, `Extra${i}`, 'APTITUDE'));
    const r = adaptTopics({
      template,
      catalogue: [...CATALOGUE, ...many],
      weaknesses: many.map((t) => w({ label: t.name })),
      round: 'GENERAL',
    });
    expect(r.topics.filter((t) => t.added)).toHaveLength(4);
  });
});

describe('reasons and what an existing plan could add', () => {
  const weak = [
    w({ label: 'Graph traversal', severity: 'CRITICAL', occurrences: 2 }),
    w({ label: 'Joins', resolved: true }),
  ];

  it('names the open weaknesses a topic is tied to, and not a resolved one', () => {
    expect(becauseOf('graphs', weak, CATALOGUE).map((b) => b.label)).toEqual(['Graph traversal']);
    expect(becauseOf('joins', weak, CATALOGUE)).toEqual([]);
  });

  it('offers what a plan lacks, strongest first, with its raised target', () => {
    const offered = missingForWeaknesses({
      have: ['arrays'],
      catalogue: CATALOGUE,
      weaknesses: weak,
    });
    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatchObject({ topic: { id: 'graphs' }, targetMinutes: 285 });
    expect(
      missingForWeaknesses({ have: ['graphs'], catalogue: CATALOGUE, weaknesses: weak }),
    ).toEqual([]);
  });
});

describe('suggested tasks', () => {
  const now = new Date('2026-10-09T09:00:00.000Z');
  const interview = (over: Partial<SuggestionInterview> = {}): SuggestionInterview => ({
    eventId: 'e1',
    company: 'Amazon',
    roundLabel: 'Technical interview',
    startsAt: new Date('2026-10-12T09:00:00.000Z'),
    away: '3 days',
    priorities: [{ category: 'DSA', label: 'DSA', remainingMinutes: 600 }],
    ...over,
  });
  const base = {
    now,
    interviews: [interview()],
    weaknesses: [w({ label: 'Graph traversal', severity: 'CRITICAL', occurrences: 2 })],
    catalogue: CATALOGUE,
    responses: new Map(),
    openTaskTitles: new Set<string>(),
  };

  it('starts with the next interview, and says why', () => {
    const [first, second] = suggestTasks(base);
    expect(first).toMatchObject({
      key: 'event:e1:DSA',
      source: 'EVENT',
      title: 'Study DSA for Amazon',
      minutes: 60,
      priority: 'SHOULD_DO',
    });
    expect(first!.reason).toBe(
      'Amazon technical interview is 3 days, and DSA has the most still to do for it (10 h left).',
    );
    expect(second).toMatchObject({
      source: 'WEAKNESS',
      title: 'Practise: Graph traversal',
      minutes: 60,
      priority: 'MUST_DO',
      topicId: 'graphs',
    });
    expect(second!.reason).toMatch(/You noted this in 2 rounds/);
    expect(second!.reason).toMatch(/It is about Graphs\./);
  });

  it('makes an interview in a day or two a must-do, and ignores one more than a week away', () => {
    const soon = suggestTasks({
      ...base,
      weaknesses: [],
      interviews: [interview({ startsAt: new Date('2026-10-10T09:00:00.000Z') })],
    });
    expect(soon[0]!.priority).toBe('MUST_DO');
    const far = suggestTasks({
      ...base,
      weaknesses: [],
      interviews: [interview({ startsAt: new Date('2026-10-30T09:00:00.000Z') })],
    });
    expect(far).toEqual([]);
  });

  it('never suggests more than three', () => {
    const many = Array.from({ length: 6 }, (_, i) => w({ label: `Weak spot ${i}` }));
    expect(suggestTasks({ ...base, weaknesses: many })).toHaveLength(3);
  });

  it('does not repeat an answered suggestion, or one that is already an open task', () => {
    const answered = suggestTasks({
      ...base,
      responses: new Map([['event:e1:DSA', { response: 'DISMISSED', atOccurrences: 0 }]]),
    });
    expect(answered.map((s) => s.key)).toEqual(['weakness:Graph traversal']);
    const open = suggestTasks({
      ...base,
      openTaskTitles: new Set(['study dsa for amazon', 'practise: graph traversal']),
    });
    expect(open).toEqual([]);
  });

  it('brings a declined weakness back only when it has come up again', () => {
    const held = new Map([
      ['weakness:Graph traversal', { response: 'DISMISSED', atOccurrences: 2 }],
    ]);
    expect(suggestTasks({ ...base, interviews: [], responses: held })).toEqual([]);
    const back = suggestTasks({
      ...base,
      interviews: [],
      weaknesses: [w({ label: 'Graph traversal', severity: 'CRITICAL', occurrences: 3 })],
      responses: held,
    });
    expect(back).toHaveLength(1);
  });

  it('suggests nothing from a resolved weakness', () => {
    expect(
      suggestTasks({ ...base, interviews: [], weaknesses: [w({ label: 'Done', resolved: true })] }),
    ).toEqual([]);
  });
});

describe('Placement Readiness with every input', () => {
  const full = {
    activeApplications: 10,
    reachedAssessment: 4,
    preparation: 50,
    upcoming: [
      { name: 'Amazon', progress: 40 },
      { name: 'Initech', progress: 0 },
    ],
    rounds: { decided: 4, cleared: 3 },
  };

  it('is a weighted sum, and says how much each part counts for', () => {
    const r = computeReadiness(full);
    // 20% + 20% at 100, 30% at 50, 15% at 20, 15% at 75.
    expect(r.score).toBe(Math.round(20 + 20 + 15 + 3 + 11.25));
    expect(r.components.map((c) => [c.key, c.weight])).toEqual([
      ['breadth', 20],
      ['depth', 20],
      ['preparation', 30],
      ['upcoming', 15],
      ['history', 15],
    ]);
    expect(r.pendingInputs).toEqual([]);
    expect(r.components.find((c) => c.key === 'upcoming')!.detail).toBe(
      'Amazon 40% ready, Initech not prepared',
    );
  });

  it('sets aside a part with nothing to measure instead of counting it as zero', () => {
    const r = computeReadiness({ ...full, preparation: null, rounds: { decided: 2, cleared: 2 } });
    expect(r.pendingInputs).toEqual(['Preparation progress', 'Historical performance']);
    expect(r.components.map((c) => c.key)).toEqual(['breadth', 'depth', 'upcoming']);
    expect(r.components.reduce((t, c) => t + c.weight, 0)).toBeGreaterThanOrEqual(99);
    expect(r.score).toBe(Math.round((100 * 20 + 100 * 20 + 20 * 15) / 55));
  });

  it('does not treat nothing coming up as a gap, but says so', () => {
    const r = computeReadiness({ ...full, upcoming: [] });
    expect(r.components.some((c) => c.key === 'upcoming')).toBe(false);
    expect(r.pendingInputs).not.toContain('Upcoming assessments');
    expect(r.notes[0]).toMatch(/Nothing is coming up/);
  });

  it('counts an assessment that is coming with nothing prepared against the score', () => {
    const ready = computeReadiness({ ...full, upcoming: [{ name: 'A', progress: 100 }] }).score;
    const unready = computeReadiness({ ...full, upcoming: [{ name: 'A', progress: 0 }] }).score;
    expect(ready - unready).toBe(15);
  });
});
