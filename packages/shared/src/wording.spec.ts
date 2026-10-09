import { describe, expect, it } from 'vitest';
import {
  suggestTasks,
  wordingHash,
  wordingHolds,
  type AdaptiveWeakness,
  type CatalogueEntry,
} from './adaptive';
import { suggestionWordingSchema } from './schemas/preparation';

const FACTS = [
  'Amazon technical interview is 3 days',
  'DSA has 10 h still to do for it',
  'You noted "Graph traversal" as a weakness',
];

describe('a model’s wording of a suggestion', () => {
  it('may say the facts differently', () => {
    expect(
      wordingHolds('Your Amazon technical interview is 3 days away, and DSA has the most to do.', [
        'Amazon technical interview is 3 days',
        'DSA has 10 h still to do for it',
      ]),
    ).toBe(true);
    expect(
      wordingHolds(
        'You noted "Graph traversal" as a weakness, and DSA has twelve hours to do.',
        FACTS,
      ),
    ).toBe(false);
  });

  it('may not add a number the facts do not have', () => {
    expect(
      wordingHolds('Amazon technical interview is in 5 days, so start with DSA now.', FACTS),
    ).toBe(false);
    // A number that is there is fine, and a number inside another is not the same number.
    expect(
      wordingHolds('Amazon technical interview is 3 days away, so start with DSA now.', FACTS),
    ).toBe(true);
    expect(
      wordingHolds('Amazon technical interview is 13 days away, so start with DSA now.', FACTS),
    ).toBe(false);
  });

  it('may not add a name, a company or a quotation the facts do not have', () => {
    expect(
      wordingHolds(
        'Amazon technical interview is 3 days away, and Google asks about DSA too.',
        FACTS,
      ),
    ).toBe(false);
    expect(
      wordingHolds('You said “Binary search” was hard, and DSA has the most still to do.', FACTS),
    ).toBe(false);
    expect(
      wordingHolds(
        'You noted "Graph traversal" as a weakness, so it is worth practising today.',
        FACTS,
      ),
    ).toBe(true);
  });

  it('may not carry a link or an address, or be too short or too long', () => {
    expect(
      wordingHolds(
        'Amazon technical interview is 3 days away, see www.example.com for DSA.',
        FACTS,
      ),
    ).toBe(false);
    expect(
      wordingHolds('Mail a@b.co about the Amazon technical interview 3 days from now.', FACTS),
    ).toBe(false);
    expect(wordingHolds('Short.', FACTS)).toBe(false);
    expect(wordingHolds('DSA '.repeat(80), FACTS)).toBe(false);
  });
});

describe('what a wording was written for', () => {
  it('changes when the title or any fact changes, and not otherwise', () => {
    const base = { title: 'Practise: Graph traversal', facts: ['a', 'b'] };
    expect(wordingHash(base)).toBe(wordingHash({ ...base, facts: ['a', 'b'] }));
    expect(wordingHash(base)).not.toBe(wordingHash({ ...base, facts: ['a', 'c'] }));
    expect(wordingHash(base)).not.toBe(wordingHash({ ...base, title: 'Practise: Graphs' }));
    expect(wordingHash(base)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('is carried by every suggestion, as the lines its reason rests on', () => {
    const weak: AdaptiveWeakness = {
      id: 'w',
      label: 'Graph traversal',
      severity: 'CRITICAL',
      occurrences: 2,
      lastSeenAt: '2026-10-01T00:00:00.000Z',
      topicId: null,
      resolved: false,
    };
    const catalogue: CatalogueEntry[] = [
      { id: 'g', name: 'Graphs', slug: 'graphs', category: 'DSA' },
    ];
    const [s] = suggestTasks({
      now: new Date('2026-10-09T09:00:00.000Z'),
      interviews: [],
      weaknesses: [weak],
      catalogue,
      responses: new Map(),
      openTaskTitles: new Set(),
    });
    expect(s!.facts).toEqual([
      'You noted "Graph traversal" as a weakness',
      'It came up in 2 rounds',
      'Its severity is critical',
      'It is about Graphs',
    ]);
    // The rules' own sentence is made of the same things, so it passes its own check.
    expect(
      wordingHolds('You noted "Graph traversal" as a weakness. It came up in 2 rounds.', s!.facts),
    ).toBe(true);
  });
});

describe('the model’s answer', () => {
  it('is clipped and capped, never trusted as given', () => {
    const parsed = suggestionWordingSchema.parse({
      items: [{ key: ` ${'k'.repeat(300)} `, text: ` ${'t'.repeat(900)} ` }],
    });
    expect(parsed.items[0]!.key).toHaveLength(120);
    expect(parsed.items[0]!.text).toHaveLength(400);
    expect(() =>
      suggestionWordingSchema.parse({
        items: Array.from({ length: 11 }, () => ({ key: 'k', text: 't' })),
      }),
    ).toThrow();
    expect(() => suggestionWordingSchema.parse({ nope: 1 })).toThrow();
  });
});
