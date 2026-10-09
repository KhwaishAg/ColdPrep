import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TARGET_MINUTES,
  ROUND_CATEGORIES,
  categoryProgress,
  daysAway,
  defaultChecklist,
  groupProgress,
  mergeTopics,
  priorities,
  remainingMinutes,
  roundKindFor,
  templateTopics,
  topicProgress,
  type TopicStudy,
} from './preparation';
import {
  addPlanTopicSchema,
  createPlanSchema,
  logStudySchema,
  updateTopicProgressSchema,
} from './schemas/preparation';

const topic = (
  topicId: string,
  category: TopicStudy['category'],
  loggedMinutes: number,
  targetMinutes = DEFAULT_TARGET_MINUTES[category],
): TopicStudy => ({ topicId, category, loggedMinutes, targetMinutes });

describe('topic progress', () => {
  it('is the share of the target studied, rounded, and never past 100', () => {
    expect(topicProgress(0, 120)).toBe(0);
    expect(topicProgress(30, 120)).toBe(25);
    expect(topicProgress(45, 120)).toBe(38);
    expect(topicProgress(120, 120)).toBe(100);
    expect(topicProgress(900, 120)).toBe(100);
  });

  it('survives nonsense: negative time and a target that is too small', () => {
    expect(topicProgress(-20, 120)).toBe(0);
    expect(topicProgress(15, 0)).toBe(100);
    expect(remainingMinutes({ loggedMinutes: 20, targetMinutes: 90 })).toBe(70);
    expect(remainingMinutes({ loggedMinutes: 500, targetMinutes: 90 })).toBe(0);
  });
});

describe('group progress', () => {
  it('is minutes done over minutes asked, so a bigger target counts for more', () => {
    // 150 of 150, and 0 of 90: 150 / 240
    expect(groupProgress([topic('a', 'DSA', 150), topic('b', 'DBMS', 0)])).toBe(63);
  });

  it('does not let one topic’s extra time make up for another', () => {
    expect(groupProgress([topic('a', 'DSA', 1000), topic('b', 'DSA', 0)])).toBe(50);
  });

  it('is 0 for nothing', () => {
    expect(groupProgress([])).toBe(0);
  });

  it('gives one bar per category that has topics, in the order the page shows them', () => {
    const bars = categoryProgress([
      topic('a', 'BEHAVIOURAL', 45),
      topic('b', 'DSA', 75),
      topic('c', 'DSA', 75),
    ]);
    expect(bars.map((b) => b.label)).toEqual(['DSA', 'Behavioural']);
    expect(bars[0]).toMatchObject({
      progress: 50,
      topics: 2,
      loggedMinutes: 150,
      targetMinutes: 300,
    });
    expect(bars[1]).toMatchObject({ progress: 50 });
  });
});

describe('merging plans', () => {
  it('counts a topic once and keeps the bigger target and the bigger amount', () => {
    const merged = mergeTopics([
      topic('a', 'DSA', 30, 150),
      topic('a', 'DSA', 90, 100),
      topic('b', 'SQL', 0),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.find((t) => t.topicId === 'a')).toMatchObject({
      loggedMinutes: 90,
      targetMinutes: 150,
    });
  });
});

describe('what to prepare first', () => {
  it('puts the biggest weighted gap first and lists at most three', () => {
    const list = priorities(
      [
        topic('a', 'DSA', 0),
        topic('b', 'SQL', 0),
        topic('c', 'BEHAVIOURAL', 0),
        topic('d', 'OPERATING_SYSTEMS', 0),
        topic('e', 'APTITUDE', 0),
      ],
      'OA',
    );
    expect(list.map((p) => p.label)).toEqual(['DSA', 'Aptitude', 'SQL']);
    expect(list[0]).toMatchObject({ remainingMinutes: 150 });
  });

  it('leans on what the round is about', () => {
    const topics = [topic('a', 'DSA', 0), topic('b', 'BEHAVIOURAL', 0, 150)];
    expect(priorities(topics, 'HR')[0]?.label).toBe('Behavioural');
    expect(priorities(topics, 'TECHNICAL')[0]?.label).toBe('DSA');
  });

  it('leaves out what is done, and has nothing when all is', () => {
    expect(priorities([topic('a', 'DSA', 150)], 'OA')).toEqual([]);
    expect(
      priorities([topic('a', 'DSA', 150), topic('b', 'SQL', 10)], 'OA').map((p) => p.label),
    ).toEqual(['SQL']);
  });
});

describe('a new plan’s topics and checklist', () => {
  const catalogue = [
    { id: '1', category: 'SQL' as const },
    { id: '2', category: 'DSA' as const },
    { id: '3', category: 'DSA' as const },
    { id: '4', category: 'BEHAVIOURAL' as const },
    { id: '5', category: 'APTITUDE' as const },
  ];

  it('takes the catalogue topics in the categories the round covers, in the round’s order', () => {
    expect(templateTopics(catalogue, 'OA').map((t) => t.id)).toEqual(['2', '3', '1', '5']);
    expect(templateTopics(catalogue, 'HR').map((t) => t.id)).toEqual(['4']);
    expect(templateTopics(catalogue, 'OA', 2)).toHaveLength(2);
    expect(ROUND_CATEGORIES.GENERAL).toContain('BEHAVIOURAL');
  });

  it('names the company in the checklist when there is one', () => {
    expect(defaultChecklist('TECHNICAL', 'Acme')[0]).toContain('Acme');
    expect(defaultChecklist('HR', null)[0]).toContain('the company');
    for (const round of ['OA', 'TECHNICAL', 'HR', 'GENERAL'] as const) {
      expect(defaultChecklist(round, null).length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('round kind', () => {
  it('comes from the event, then the application stage, then the title', () => {
    expect(roundKindFor({ category: 'ONLINE_ASSESSMENT' })).toBe('OA');
    expect(roundKindFor({ stage: 'OA_PPT' })).toBe('OA');
    expect(roundKindFor({ category: 'INTERVIEW', stage: 'HR_INTERVIEW' })).toBe('HR');
    expect(roundKindFor({ category: 'INTERVIEW', stage: 'TECHNICAL_INTERVIEW' })).toBe('TECHNICAL');
    expect(roundKindFor({ category: 'INTERVIEW' }, 'HR round with Priya')).toBe('HR');
    expect(roundKindFor({ category: 'INTERVIEW' }, 'Chat with the team')).toBe('TECHNICAL');
    expect(roundKindFor({ category: 'TASK' })).toBe('GENERAL');
  });
});

describe('how far away', () => {
  const now = new Date(2026, 9, 9, 15, 0);
  it('speaks in days, then weeks', () => {
    expect(daysAway(new Date(2026, 9, 9, 9, 0), now)).toBe('Today');
    expect(daysAway(new Date(2026, 9, 10, 0, 30), now)).toBe('Tomorrow');
    expect(daysAway(new Date(2026, 9, 12, 9, 0), now)).toBe('3 days');
    expect(daysAway(new Date(2026, 9, 30, 9, 0), now)).toBe('3 weeks');
  });
});

describe('the request shapes', () => {
  it('accept a plan for an application, and fill in the round', () => {
    const parsed = createPlanSchema.parse({ applicationId: 'x'.repeat(25) });
    expect(parsed.roundKind).toBe('GENERAL');
    expect(() => createPlanSchema.parse({ roundKind: 'MAGIC' })).toThrow();
  });

  it('keep study time and targets inside sensible limits', () => {
    expect(() => logStudySchema.parse({ topicId: 'x'.repeat(25), minutes: 0 })).toThrow();
    expect(() => logStudySchema.parse({ topicId: 'x'.repeat(25), minutes: 601 })).toThrow();
    expect(logStudySchema.parse({ topicId: 'x'.repeat(25), minutes: 45 }).minutes).toBe(45);
    expect(() => updateTopicProgressSchema.parse({ targetMinutes: 5 })).toThrow();
    expect(() => updateTopicProgressSchema.parse({ targetMinutes: 5000 })).toThrow();
    expect(updateTopicProgressSchema.parse({ confidence: null }).confidence).toBeNull();
    expect(() => addPlanTopicSchema.parse({})).toThrow();
  });
});
