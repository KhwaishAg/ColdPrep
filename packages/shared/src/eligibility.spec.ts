import { describe, expect, it } from 'vitest';
import {
  describeRule,
  evaluateEligibility,
  sameBranch,
  type EligibilityProfile,
  type EligibilityRuleRow,
} from './eligibility';
import type { EligibilityRuleType } from './enums';

const profile: EligibilityProfile = {
  cgpa: 8.1,
  cgpaScale: 10,
  branch: 'Computer Science and Engineering',
  graduationYear: 2027,
  activeBacklogs: 0,
  totalBacklogs: 1,
};
const ctx = { hasExistingOffer: false };

let n = 0;
function rule(type: EligibilityRuleType, config: Record<string, unknown> = {}): EligibilityRuleRow {
  n += 1;
  return { id: `r${n}`, type, config, label: describeRule(type, config) };
}

describe('evaluateEligibility (FR-011)', () => {
  it('is eligible when every rule passes', () => {
    const out = evaluateEligibility(
      [
        rule('MIN_CGPA', { min: 7.5 }),
        rule('ALLOWED_BRANCHES', { branches: ['CSE', 'IT'] }),
        rule('GRADUATION_YEAR', { years: [2027] }),
        rule('MAX_ACTIVE_BACKLOGS', { max: 0 }),
      ],
      profile,
      ctx,
    );
    expect(out.verdict).toBe('ELIGIBLE');
    expect(out.headline).toBe('Eligible');
    expect(out.decidedBy).toBeNull();
  });

  it('names the failed rule, with what was expected and what the student has', () => {
    const out = evaluateEligibility([rule('MIN_CGPA', { min: 8.5 })], profile, ctx);
    expect(out.verdict).toBe('NOT_ELIGIBLE');
    expect(out.headline).toBe('Not eligible: Minimum CGPA 8.5');
    expect(out.decidedBy?.type).toBe('MIN_CGPA');
    expect(out.decidedBy?.message).toBe('Needs a CGPA of at least 8.5. Yours is 8.1.');
  });

  it('names the first failing rule when several fail', () => {
    const out = evaluateEligibility(
      [
        rule('MIN_CGPA', { min: 7 }),
        rule('MAX_TOTAL_BACKLOGS', { max: 0 }),
        rule('GRADUATION_YEAR', { years: [2026] }),
      ],
      profile,
      ctx,
    );
    expect(out.decidedBy?.type).toBe('MAX_TOTAL_BACKLOGS');
    expect(out.results.filter((r) => r.status === 'FAIL')).toHaveLength(2);
  });

  it('passes a CGPA exactly on the threshold', () => {
    const out = evaluateEligibility([rule('MIN_CGPA', { min: 8.1 })], profile, ctx);
    expect(out.verdict).toBe('ELIGIBLE');
  });

  it('never reads a 4-point CGPA as a 10-point one', () => {
    const fourPoint = { ...profile, cgpa: 3.2, cgpaScale: 4 };
    // 3.2 / 4 = 80%, which is 8.0 on a 10-point scale.
    expect(evaluateEligibility([rule('MIN_CGPA', { min: 7.5 })], fourPoint, ctx).verdict).toBe(
      'ELIGIBLE',
    );
    expect(evaluateEligibility([rule('MIN_CGPA', { min: 8.5 })], fourPoint, ctx).verdict).toBe(
      'NOT_ELIGIBLE',
    );
  });

  it('asks for the CGPA rather than guessing when the profile has none', () => {
    const out = evaluateEligibility(
      [rule('MIN_CGPA', { min: 7 })],
      { ...profile, cgpa: null },
      ctx,
    );
    expect(out.verdict).toBe('NEEDS_CHECK');
    expect(out.decidedBy?.message).toContain('add your CGPA');
  });

  it('asks for the branch and graduation year when they are missing', () => {
    const bare = { ...profile, branch: null, graduationYear: null };
    expect(
      evaluateEligibility([rule('ALLOWED_BRANCHES', { branches: ['CSE'] })], bare, ctx).verdict,
    ).toBe('NEEDS_CHECK');
    expect(
      evaluateEligibility([rule('GRADUATION_YEAR', { years: [2027] })], bare, ctx).verdict,
    ).toBe('NEEDS_CHECK');
  });

  it('matches a branch written long or short, but not by substring', () => {
    expect(sameBranch('CSE', 'Computer Science & Engineering')).toBe(true);
    expect(sameBranch('IT', 'Information Technology')).toBe(true);
    expect(sameBranch('IT', 'Mechanical')).toBe(false);
    expect(sameBranch('ECE', 'Electronics and Communication Engineering')).toBe(true);
    expect(sameBranch('Biotechnology', 'Biotechnology')).toBe(true);
  });

  it('fails a no-existing-offer rule only when an offer is held', () => {
    const r = [rule('NO_EXISTING_OFFER')];
    expect(evaluateEligibility(r, profile, { hasExistingOffer: false }).verdict).toBe('ELIGIBLE');
    const out = evaluateEligibility(r, profile, { hasExistingOffer: true });
    expect(out.verdict).toBe('NOT_ELIGIBLE');
    expect(out.headline).toBe('Not eligible: No existing offer');
  });

  describe('rules the profile cannot answer', () => {
    it('are not counted as eligible until the student confirms them', () => {
      const out = evaluateEligibility(
        [
          rule('MIN_CGPA', { min: 7 }),
          rule('GENDER_SPECIFIC_DRIVE', { description: 'Women only', confirmed: false }),
        ],
        profile,
        ctx,
      );
      expect(out.verdict).toBe('NEEDS_CHECK');
      expect(out.headline).toBe('Check: Women only');
    });

    it('count once confirmed', () => {
      const out = evaluateEligibility(
        [rule('CUSTOM', { description: 'Has a laptop', confirmed: true })],
        profile,
        ctx,
      );
      expect(out.verdict).toBe('ELIGIBLE');
    });

    it('lose to a rule that has already failed', () => {
      const out = evaluateEligibility(
        [rule('CUSTOM', { description: 'Has a laptop' }), rule('MIN_CGPA', { min: 9.5 })],
        profile,
        ctx,
      );
      expect(out.verdict).toBe('NOT_ELIGIBLE');
      expect(out.decidedBy?.type).toBe('MIN_CGPA');
    });
  });

  it('says so, rather than claiming eligibility, when a drive has no rules', () => {
    const out = evaluateEligibility([], profile, ctx);
    expect(out.verdict).toBe('NO_RULES');
    expect(out.headline).toBe('No rules set');
  });
});

describe('describeRule', () => {
  it('words each rule the way the screen shows it', () => {
    expect(describeRule('MIN_CGPA', { min: 7.5 })).toBe('Minimum CGPA 7.5');
    expect(describeRule('MIN_CGPA', { min: 3, scale: 4 })).toBe('Minimum CGPA 3 (out of 4)');
    expect(describeRule('MAX_ACTIVE_BACKLOGS', { max: 0 })).toBe('No active backlogs');
    expect(describeRule('MAX_ACTIVE_BACKLOGS', { max: 2 })).toBe('At most 2 active backlogs');
    expect(describeRule('GRADUATION_YEAR', { years: [2026, 2027] })).toBe(
      'Graduation year: 2026, 2027',
    );
  });
});
