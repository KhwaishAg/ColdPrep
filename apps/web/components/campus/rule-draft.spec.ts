import { describe, expect, it } from 'vitest';
import { eligibilityRuleSchema } from '@coldprep/shared';
import { draftFromRule, ruleFromDraft } from './rule-draft';

describe('rule drafts', () => {
  it('turns what is typed into a rule the shared schema accepts', () => {
    const parsed = eligibilityRuleSchema.parse(ruleFromDraft({ type: 'MIN_CGPA', value: '7.5' }));
    expect(parsed).toMatchObject({ type: 'MIN_CGPA', min: 7.5 });

    expect(
      eligibilityRuleSchema.parse(
        ruleFromDraft({ type: 'ALLOWED_BRANCHES', value: 'CSE, IT\nECE' }),
      ),
    ).toMatchObject({ branches: ['CSE', 'IT', 'ECE'] });

    expect(
      eligibilityRuleSchema.parse(ruleFromDraft({ type: 'GRADUATION_YEAR', value: '2026, 2027' })),
    ).toMatchObject({ years: [2026, 2027] });
  });

  it('never reads a blank number as zero', () => {
    const result = eligibilityRuleSchema.safeParse(ruleFromDraft({ type: 'MIN_CGPA', value: '' }));
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('Say the minimum CGPA.');
  });

  it('allows zero where zero means none', () => {
    const parsed = eligibilityRuleSchema.parse(
      ruleFromDraft({ type: 'MAX_ACTIVE_BACKLOGS', value: '0' }),
    );
    expect(parsed).toMatchObject({ max: 0 });
  });

  it('asks for a description on a custom rule', () => {
    const result = eligibilityRuleSchema.safeParse(ruleFromDraft({ type: 'CUSTOM', value: '  ' }));
    expect(result.success).toBe(false);
  });

  it('needs no value for a rule that has none', () => {
    expect(
      eligibilityRuleSchema.safeParse(ruleFromDraft({ type: 'NO_EXISTING_OFFER', value: '' }))
        .success,
    ).toBe(true);
  });

  it('round-trips a saved rule back into an editable draft', () => {
    expect(draftFromRule('MIN_CGPA', { min: 7.5, scale: 10 })).toEqual({
      type: 'MIN_CGPA',
      value: '7.5',
    });
    expect(draftFromRule('ALLOWED_BRANCHES', { branches: ['CSE', 'IT'] }).value).toBe('CSE, IT');
    expect(draftFromRule('CUSTOM', { description: 'Has a laptop', confirmed: true }).value).toBe(
      'Has a laptop',
    );
  });
});
