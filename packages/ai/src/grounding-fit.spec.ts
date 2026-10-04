import { describe, expect, it } from 'vitest';
import { fitMatchingSchema, fitSummarySchema } from '@coldprep/shared';
import { groundFitMatches, groundFitSummary, type FitItem } from './grounding-fit';

const items: FitItem[] = [
  {
    key: 'project:p1',
    type: 'PROJECT',
    id: 'p1',
    name: 'Ticket router',
    text: 'Ticket router. Routes helpdesk tickets using a small classifier and a REST API. Python, FastAPI',
  },
  { key: 'skill:k1', type: 'SKILL', id: 'k1', name: 'Python', text: 'Python (advanced)' },
];
const ids = new Set(['r1', 'r2', 'r3']);
const parse = (matches: unknown[]) => fitMatchingSchema.parse({ matches });

describe('matches a model proposes for a fit', () => {
  it('keeps one that names a real requirement and item and quotes it', () => {
    const out = groundFitMatches(
      parse([
        { requirementId: 'r1', itemKey: 'project:p1', strength: 'good', quote: 'a REST   API' },
      ]),
      ids,
      items,
    );
    expect(out.droppedCount).toBe(0);
    expect(out.matches[0]).toMatchObject({
      requirementId: 'r1',
      itemType: 'PROJECT',
      itemId: 'p1',
      itemName: 'Ticket router',
      strength: 'GOOD',
    });
  });

  it('drops an item that does not exist, a quote that is not in it, or a requirement it was not asked about', () => {
    const out = groundFitMatches(
      parse([
        { requirementId: 'r1', itemKey: 'skill:made-up', quote: 'Python' },
        { requirementId: 'r2', itemKey: 'project:p1', quote: 'ran a Kubernetes cluster' },
        { requirementId: 'r9', itemKey: 'project:p1', quote: 'REST API' },
        { requirementId: 'r3', itemKey: 'project:p1', quote: 'ab' },
      ]),
      ids,
      items,
    );
    expect(out.matches).toHaveLength(0);
    expect(out.droppedCount).toBe(4);
  });

  it('takes the first match for a requirement and no more', () => {
    const out = groundFitMatches(
      parse([
        { requirementId: 'r1', itemKey: 'project:p1', quote: 'REST API' },
        { requirementId: 'r1', itemKey: 'skill:k1', quote: 'Python' },
      ]),
      ids,
      items,
    );
    expect(out.matches).toHaveLength(1);
    expect(out.droppedCount).toBe(1);
  });

  it('turns anything but GOOD into PARTIAL', () => {
    const out = groundFitMatches(
      parse([
        { requirementId: 'r1', itemKey: 'project:p1', strength: 'PERFECT', quote: 'REST API' },
      ]),
      ids,
      items,
    );
    expect(out.matches[0]?.strength).toBe('PARTIAL');
  });
});

describe('a summary of a fit', () => {
  const summary = (text: string) => fitSummarySchema.parse({ summary: text });

  it('may use the score and counts it was given', () => {
    expect(
      groundFitSummary(summary('You cover 4 of the 6 requirements, a 72% match.'), [72, 6, 4]),
    ).toContain('72%');
  });

  it('is refused when it adds a figure', () => {
    expect(groundFitSummary(summary('You are a 97% match.'), [72, 6, 4])).toBeNull();
    expect(groundFitSummary(summary('You have 5 years of Python.'), [72, 6, 4])).toBeNull();
  });

  it('is refused when it says nothing', () => {
    expect(groundFitSummary(summary('Ok'), [72])).toBeNull();
  });
});
