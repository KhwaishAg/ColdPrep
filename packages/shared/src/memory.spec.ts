import { describe, expect, it } from 'vitest';
import {
  addEvidence,
  assessmentTypeFor,
  isRepeated,
  occurrencesOf,
  rankWeaknesses,
  roundTitle,
  weaknessKey,
  type WeaknessEvidence,
} from './memory';
import {
  createRoundSchema,
  questionSchema,
  updateWeaknessSchema,
  weaknessSchema,
} from './schemas/memory';

const ev = (
  assessmentId: string | null,
  extra: Partial<WeaknessEvidence> = {},
): WeaknessEvidence => ({
  assessmentId,
  round: 'Amazon technical interview',
  at: '2026-10-01T10:00:00.000Z',
  ...extra,
});

describe('recognising the same weakness', () => {
  it('ignores case, punctuation, filler words, plurals and word order', () => {
    const same = [
      'System design explanation',
      'system-design EXPLANATION!',
      'Explanation of the system design',
      'explanations, system design',
    ].map(weaknessKey);
    expect(new Set(same).size).toBe(1);
  });

  it('keeps a different word as a different weakness', () => {
    expect(weaknessKey('System design basics')).not.toBe(weaknessKey('System design explanation'));
    expect(weaknessKey('Graph traversal')).not.toBe(weaknessKey('Graph theory'));
    // "not" is not filler: "not confident" is not "confident".
    expect(weaknessKey('Not confident')).not.toBe(weaknessKey('Confident'));
  });

  it('copes with nothing but filler', () => {
    expect(weaknessKey('the of a')).toBe('');
  });
});

describe('evidence and counting', () => {
  it('adds a round once, however often it is recorded', () => {
    const once = addEvidence([], ev('r1'));
    expect(addEvidence(once, ev('r1'))).toHaveLength(1);
    expect(addEvidence(once, ev('r2'))).toHaveLength(2);
  });

  it('counts a direct note each time, since it has no round to be recorded twice from', () => {
    const two = addEvidence(addEvidence([], ev(null)), ev(null));
    expect(two).toHaveLength(2);
  });

  it('does not count a round that has since been deleted', () => {
    expect(occurrencesOf([ev('r1'), ev(null, { roundDeleted: true }), ev('r2')])).toBe(2);
    expect(isRepeated(1)).toBe(false);
    expect(isRepeated(2)).toBe(true);
  });
});

describe('ranking', () => {
  const w = (
    id: string,
    occurrences: number,
    severity: 'MINOR' | 'MODERATE' | 'CRITICAL',
    last: string,
  ) => ({
    id,
    occurrences,
    severity,
    lastSeenAt: last,
  });

  it('puts repeats first, then the most serious, then the most recent', () => {
    const ranked = rankWeaknesses([
      w('minor-new', 1, 'MINOR', '2026-10-09'),
      w('crit-old', 1, 'CRITICAL', '2026-09-01'),
      w('twice', 2, 'MINOR', '2026-08-01'),
      w('crit-new', 1, 'CRITICAL', '2026-10-01'),
    ]);
    expect(ranked.map((x) => x.id)).toEqual(['twice', 'crit-new', 'crit-old', 'minor-new']);
  });

  it('does not change the list it is given', () => {
    const list = [w('a', 1, 'MINOR', '2026-10-01'), w('b', 2, 'MINOR', '2026-10-01')];
    rankWeaknesses(list);
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('the kind of round an event was', () => {
  it('comes from the category, then the title, then the stage', () => {
    expect(assessmentTypeFor({ category: 'ONLINE_ASSESSMENT', title: 'HR round' })).toBe(
      'ONLINE_ASSESSMENT',
    );
    expect(assessmentTypeFor({ category: 'INTERVIEW', title: 'Group Discussion' })).toBe(
      'GROUP_DISCUSSION',
    );
    expect(assessmentTypeFor({ category: 'INTERVIEW', title: 'Take-home assignment' })).toBe(
      'TAKE_HOME',
    );
    expect(assessmentTypeFor({ category: 'INTERVIEW', title: 'HR round with Priya' })).toBe(
      'HR_INTERVIEW',
    );
    expect(assessmentTypeFor({ category: 'INTERVIEW', title: 'Managerial round' })).toBe(
      'MANAGERIAL_INTERVIEW',
    );
    expect(assessmentTypeFor({ category: 'INTERVIEW', title: 'Call' }, 'HR_INTERVIEW')).toBe(
      'HR_INTERVIEW',
    );
    expect(assessmentTypeFor({ category: 'INTERVIEW', title: 'Call' })).toBe('TECHNICAL_INTERVIEW');
  });

  it('is titled by company and kind', () => {
    expect(roundTitle('Amazon', 'HR_INTERVIEW')).toBe('Amazon hr interview');
  });
});

describe('the request shapes', () => {
  const id = 'x'.repeat(25);

  it('need a question, a label, and a real date and kind', () => {
    expect(() => questionSchema.parse({ text: '  ' })).toThrow();
    expect(() => weaknessSchema.parse({ label: '' })).toThrow();
    expect(weaknessSchema.parse({ label: 'Pacing' }).severity).toBe('MODERATE');
    expect(() =>
      createRoundSchema.parse({
        applicationId: id,
        type: 'CHAT',
        occurredAt: '2026-10-01T10:00:00Z',
      }),
    ).toThrow();
    expect(() =>
      createRoundSchema.parse({ applicationId: id, type: 'HR_INTERVIEW', occurredAt: 'today' }),
    ).toThrow();
  });

  it('fill in a round that was only just noted', () => {
    const parsed = createRoundSchema.parse({
      applicationId: id,
      type: 'HR_INTERVIEW',
      occurredAt: '2026-10-01T10:00:00Z',
    });
    expect(parsed.outcome).toBe('PENDING');
  });

  it('lets a weakness be resolved or reopened', () => {
    expect(updateWeaknessSchema.parse({ resolved: true }).resolved).toBe(true);
    expect(() => updateWeaknessSchema.parse({ severity: 'HUGE' })).toThrow();
  });
});
