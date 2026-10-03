import type { EligibilityRuleType, RuleConfigShape } from '@coldprep/shared';
import { splitList } from '@/lib/use-entity-form';

/**
 * An eligibility rule as the student types it (FR-011).
 *
 * The form holds one string per rule; this turns it into the shape the shared
 * `eligibilityRuleSchema` validates, so the form and the API cannot disagree
 * about what a rule is. Blank numbers become `undefined` on purpose: a
 * coerced empty string is 0, which would silently read as "minimum CGPA 0".
 */
export interface RuleDraft {
  type: EligibilityRuleType;
  value: string;
}

export interface RuleTypeOption {
  type: EligibilityRuleType;
  label: string;
  /** What the single input asks for; null when the rule needs none. */
  field: { label: string; placeholder: string; inputMode?: 'decimal' | 'numeric' | 'text' } | null;
}

export const RULE_TYPE_OPTIONS: readonly RuleTypeOption[] = [
  {
    type: 'MIN_CGPA',
    label: 'Minimum CGPA',
    field: { label: 'At least', placeholder: '7.5', inputMode: 'decimal' },
  },
  {
    type: 'ALLOWED_BRANCHES',
    label: 'Allowed branches',
    field: { label: 'Branches', placeholder: 'CSE, IT, ECE' },
  },
  {
    type: 'GRADUATION_YEAR',
    label: 'Graduation year',
    field: { label: 'Years', placeholder: '2027', inputMode: 'numeric' },
  },
  {
    type: 'MAX_ACTIVE_BACKLOGS',
    label: 'Active backlogs',
    field: { label: 'At most', placeholder: '0', inputMode: 'numeric' },
  },
  {
    type: 'MAX_TOTAL_BACKLOGS',
    label: 'Total backlogs',
    field: { label: 'At most', placeholder: '0', inputMode: 'numeric' },
  },
  { type: 'NO_EXISTING_OFFER', label: 'No existing offer', field: null },
  {
    type: 'GENDER_SPECIFIC_DRIVE',
    label: 'Gender-specific drive',
    field: { label: 'As the notice words it', placeholder: 'Open to women candidates only' },
  },
  {
    type: 'CUSTOM',
    label: 'Something else',
    field: { label: 'Requirement', placeholder: 'Needs a personal laptop' },
  },
];

export function optionFor(type: EligibilityRuleType): RuleTypeOption {
  return RULE_TYPE_OPTIONS.find((o) => o.type === type) as RuleTypeOption;
}

export function emptyDraft(type: EligibilityRuleType = 'MIN_CGPA'): RuleDraft {
  return { type, value: '' };
}

const numberOrUndefined = (value: string): number | undefined => {
  const trimmed = value.trim();
  return trimmed === '' || Number.isNaN(Number(trimmed)) ? undefined : Number(trimmed);
};

/** The object `eligibilityRuleSchema` parses. */
export function ruleFromDraft(draft: RuleDraft): Record<string, unknown> {
  switch (draft.type) {
    case 'MIN_CGPA':
      return { type: draft.type, min: numberOrUndefined(draft.value) };
    case 'ALLOWED_BRANCHES':
      return { type: draft.type, branches: splitList(draft.value) };
    case 'GRADUATION_YEAR':
      return { type: draft.type, years: splitList(draft.value).map(Number) };
    case 'MAX_ACTIVE_BACKLOGS':
    case 'MAX_TOTAL_BACKLOGS':
      return { type: draft.type, max: numberOrUndefined(draft.value) };
    case 'NO_EXISTING_OFFER':
      return { type: draft.type };
    case 'GENDER_SPECIFIC_DRIVE':
    case 'CUSTOM':
      return { type: draft.type, description: draft.value.trim() };
  }
}

/** The inverse, for editing a saved rule. */
export function draftFromRule(type: EligibilityRuleType, config: RuleConfigShape): RuleDraft {
  switch (type) {
    case 'MIN_CGPA':
      return { type, value: config.min === undefined ? '' : String(config.min) };
    case 'ALLOWED_BRANCHES':
      return { type, value: (config.branches ?? []).join(', ') };
    case 'GRADUATION_YEAR':
      return { type, value: (config.years ?? []).join(', ') };
    case 'MAX_ACTIVE_BACKLOGS':
    case 'MAX_TOTAL_BACKLOGS':
      return { type, value: config.max === undefined ? '' : String(config.max) };
    case 'NO_EXISTING_OFFER':
      return { type, value: '' };
    case 'GENDER_SPECIFIC_DRIVE':
    case 'CUSTOM':
      return { type, value: config.description ?? '' };
  }
}
