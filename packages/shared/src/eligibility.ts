import type { EligibilityRuleType } from './enums';

/**
 * Campus eligibility (FR-011).
 *
 * Pure functions, no I/O: the API evaluates with them and the web app uses the
 * same code to word a rule, so a rule reads identically everywhere.
 *
 * The one decision worth knowing: when a rule cannot be answered from the
 * student's profile (a gender-specific drive, a custom rule, or a profile field
 * that is empty) the result is `NEEDS_CHECK`, never a pass. Guessing "eligible"
 * is the wrong direction to be wrong in.
 */

export interface EligibilityProfile {
  readonly cgpa: number | null;
  readonly cgpaScale: number;
  readonly branch: string | null;
  readonly graduationYear: number | null;
  readonly activeBacklogs: number;
  readonly totalBacklogs: number;
}

export interface EligibilityRuleRow {
  readonly id: string;
  readonly type: EligibilityRuleType;
  readonly config: unknown;
  readonly label: string;
}

export interface EligibilityContext {
  /** True when the student already holds an offer from another on-campus drive. */
  readonly hasExistingOffer: boolean;
}

export type RuleStatus = 'PASS' | 'FAIL' | 'NEEDS_CHECK';

export interface RuleResult {
  readonly ruleId: string;
  readonly type: EligibilityRuleType;
  readonly label: string;
  readonly status: RuleStatus;
  /** What the rule asks for, in words. */
  readonly expected: string;
  /** What the student has, in words; null when it is not applicable or not known. */
  readonly actual: string | null;
  /** One sentence for the screen, e.g. "Needs a CGPA of at least 7.5. Yours is 7.2." */
  readonly message: string;
}

export type EligibilityVerdict = 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'NEEDS_CHECK' | 'NO_RULES';

export interface EligibilityResult {
  readonly verdict: EligibilityVerdict;
  /** Short label for the table: "Eligible", "Not eligible: Minimum CGPA 7.5", ... */
  readonly headline: string;
  /** The rule that decided a non-eligible verdict. */
  readonly decidedBy: RuleResult | null;
  readonly results: readonly RuleResult[];
}

/** Rules a person has to answer, because the profile cannot. */
export const MANUAL_RULE_TYPES: readonly EligibilityRuleType[] = [
  'GENDER_SPECIFIC_DRIVE',
  'CUSTOM',
];

export function isManualRule(type: EligibilityRuleType): boolean {
  return MANUAL_RULE_TYPES.includes(type);
}

// ---- config shapes ---------------------------------------------------------

export interface RuleConfigShape {
  min?: number;
  scale?: number;
  branches?: string[];
  years?: number[];
  max?: number;
  description?: string;
  /** For manual rules: the student has ticked that they meet it. */
  confirmed?: boolean;
}

function asConfig(config: unknown): RuleConfigShape {
  return config && typeof config === 'object' ? (config as RuleConfigShape) : {};
}

function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

/** The sentence a rule is shown as. Used for the stored label so the UI never re-derives it. */
export function describeRule(type: EligibilityRuleType, rawConfig: unknown): string {
  const c = asConfig(rawConfig);
  switch (type) {
    case 'MIN_CGPA':
      return `Minimum CGPA ${trimNumber(c.min ?? 0)}${c.scale && c.scale !== 10 ? ` (out of ${trimNumber(c.scale)})` : ''}`;
    case 'ALLOWED_BRANCHES':
      return `Branches: ${(c.branches ?? []).join(', ') || 'none listed'}`;
    case 'GRADUATION_YEAR':
      return `Graduation year: ${(c.years ?? []).join(', ') || 'none listed'}`;
    case 'MAX_ACTIVE_BACKLOGS':
      return c.max === 0 ? 'No active backlogs' : `At most ${c.max ?? 0} active backlogs`;
    case 'MAX_TOTAL_BACKLOGS':
      return c.max === 0 ? 'No backlogs at all' : `At most ${c.max ?? 0} backlogs in total`;
    case 'NO_EXISTING_OFFER':
      return 'No existing offer';
    case 'GENDER_SPECIFIC_DRIVE':
      return c.description?.trim() || 'Drive open to a specific gender only';
    case 'CUSTOM':
      return c.description?.trim() || 'Custom requirement';
  }
}

// ---- branches --------------------------------------------------------------

/**
 * Colleges write the same branch many ways ("CSE", "Computer Science and
 * Engineering"). Matching is by a canonical key so a rule of "CSE" does not
 * fail a student who typed the long form. Substring matching is deliberately
 * not used: "IT" would match half the alphabet.
 */
const BRANCH_ALIASES: readonly (readonly string[])[] = [
  ['cse', 'cs', 'computerscience', 'computerscienceengineering', 'computerscienceandengineering'],
  ['it', 'informationtechnology', 'informationtechnologyengineering'],
  [
    'ece',
    'electronicscommunication',
    'electronicsandcommunication',
    'electronicsandcommunicationengineering',
  ],
  ['eee', 'electricalelectronics', 'electricalandelectronicsengineering'],
  ['ee', 'electrical', 'electricalengineering'],
  ['me', 'mechanical', 'mechanicalengineering'],
  ['ce', 'civil', 'civilengineering'],
  ['aiml', 'aiandml', 'artificialintelligenceandmachinelearning', 'csaiml'],
  ['ds', 'datascience', 'csds', 'computerscienceandengineeringdatascience'],
];

export function branchKey(value: string): string {
  const flat = value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
  const hit = BRANCH_ALIASES.find((group) => group.includes(flat));
  return hit ? (hit[0] as string) : flat;
}

export function sameBranch(a: string, b: string): boolean {
  return branchKey(a) === branchKey(b);
}

// ---- evaluation ------------------------------------------------------------

function result(
  rule: EligibilityRuleRow,
  status: RuleStatus,
  expected: string,
  actual: string | null,
  message: string,
): RuleResult {
  return { ruleId: rule.id, type: rule.type, label: rule.label, status, expected, actual, message };
}

function missing(rule: EligibilityRuleRow, expected: string, what: string): RuleResult {
  return result(
    rule,
    'NEEDS_CHECK',
    expected,
    null,
    `${rule.label}: add ${what} to your profile so this can be checked.`,
  );
}

export function evaluateRule(
  rule: EligibilityRuleRow,
  profile: EligibilityProfile,
  context: EligibilityContext,
): RuleResult {
  const c = asConfig(rule.config);

  switch (rule.type) {
    case 'MIN_CGPA': {
      const ruleScale = c.scale && c.scale > 0 ? c.scale : 10;
      const min = c.min ?? 0;
      const expected = `CGPA of at least ${trimNumber(min)}${ruleScale !== 10 ? ` out of ${trimNumber(ruleScale)}` : ''}`;
      if (profile.cgpa === null || profile.cgpaScale <= 0)
        return missing(rule, expected, 'your CGPA');
      // Compare on the rule's scale, so a 4-point CGPA is never read as a 10-point one.
      const onRuleScale = (profile.cgpa / profile.cgpaScale) * ruleScale;
      const actual = trimNumber(Number(onRuleScale.toFixed(2)));
      return onRuleScale + 1e-9 >= min
        ? result(
            rule,
            'PASS',
            expected,
            actual,
            `Your CGPA of ${actual} meets the minimum of ${trimNumber(min)}.`,
          )
        : result(
            rule,
            'FAIL',
            expected,
            actual,
            `Needs a CGPA of at least ${trimNumber(min)}. Yours is ${actual}.`,
          );
    }

    case 'ALLOWED_BRANCHES': {
      const branches = c.branches ?? [];
      const expected = `Branch: ${branches.join(', ') || 'none listed'}`;
      if (!profile.branch?.trim()) return missing(rule, expected, 'your branch');
      const branch = profile.branch;
      return branches.some((b) => sameBranch(b, branch))
        ? result(rule, 'PASS', expected, branch, `Your branch, ${branch}, is open to this drive.`)
        : result(
            rule,
            'FAIL',
            expected,
            branch,
            `Open to ${branches.join(', ')} only. Your branch is ${branch}.`,
          );
    }

    case 'GRADUATION_YEAR': {
      const years = c.years ?? [];
      const expected = `Graduating in ${years.join(' or ') || 'a listed year'}`;
      if (profile.graduationYear === null) return missing(rule, expected, 'your graduation year');
      const year = profile.graduationYear;
      return years.includes(year)
        ? result(
            rule,
            'PASS',
            expected,
            String(year),
            `You graduate in ${year}, which this drive accepts.`,
          )
        : result(
            rule,
            'FAIL',
            expected,
            String(year),
            `For the ${years.join(' or ')} batch. You graduate in ${year}.`,
          );
    }

    case 'MAX_ACTIVE_BACKLOGS': {
      const max = c.max ?? 0;
      const expected = max === 0 ? 'No active backlogs' : `At most ${max} active backlogs`;
      const have = profile.activeBacklogs;
      return have <= max
        ? result(
            rule,
            'PASS',
            expected,
            String(have),
            `Your active backlogs (${have}) are within the limit.`,
          )
        : result(
            rule,
            'FAIL',
            expected,
            String(have),
            `Allows ${max === 0 ? 'no' : `at most ${max}`} active backlogs. You have ${have}.`,
          );
    }

    case 'MAX_TOTAL_BACKLOGS': {
      const max = c.max ?? 0;
      const expected = max === 0 ? 'No backlogs at all' : `At most ${max} backlogs in total`;
      const have = profile.totalBacklogs;
      return have <= max
        ? result(
            rule,
            'PASS',
            expected,
            String(have),
            `Your total backlogs (${have}) are within the limit.`,
          )
        : result(
            rule,
            'FAIL',
            expected,
            String(have),
            `Allows ${max === 0 ? 'none' : `at most ${max}`} in total. You have ${have}.`,
          );
    }

    case 'NO_EXISTING_OFFER':
      return context.hasExistingOffer
        ? result(
            rule,
            'FAIL',
            'No existing offer',
            'Holds an offer',
            'This drive is for students without an offer, and you already hold one.',
          )
        : result(
            rule,
            'PASS',
            'No existing offer',
            'No offer held',
            'You do not hold an offer from another drive.',
          );

    case 'GENDER_SPECIFIC_DRIVE':
    case 'CUSTOM':
      return c.confirmed
        ? result(
            rule,
            'PASS',
            rule.label,
            'You confirmed this',
            `You confirmed you meet: ${rule.label}.`,
          )
        : result(rule, 'NEEDS_CHECK', rule.label, null, `Check this one yourself: ${rule.label}.`);
  }
}

/**
 * Evaluates every rule and decides the verdict.
 *
 * A failed rule outranks a rule that merely needs checking: if you are already
 * out on CGPA there is no point asking you to tick a box. Rules are reported in
 * the order the drive lists them, and the first of the deciding kind is named.
 */
export function evaluateEligibility(
  rules: readonly EligibilityRuleRow[],
  profile: EligibilityProfile,
  context: EligibilityContext,
): EligibilityResult {
  if (rules.length === 0) {
    return { verdict: 'NO_RULES', headline: 'No rules set', decidedBy: null, results: [] };
  }

  const results = rules.map((rule) => evaluateRule(rule, profile, context));
  const failed = results.find((r) => r.status === 'FAIL');
  if (failed) {
    return {
      verdict: 'NOT_ELIGIBLE',
      headline: `Not eligible: ${failed.label}`,
      decidedBy: failed,
      results,
    };
  }
  const unsure = results.find((r) => r.status === 'NEEDS_CHECK');
  if (unsure) {
    return {
      verdict: 'NEEDS_CHECK',
      headline: `Check: ${unsure.label}`,
      decidedBy: unsure,
      results,
    };
  }
  return { verdict: 'ELIGIBLE', headline: 'Eligible', decidedBy: null, results };
}
