import { sameBranch } from './eligibility';
import { buildSkillIndex, matchSkill, normaliseSkillLabel, type SkillIndex } from './skills';
import type { StatusDescriptor } from './labels';

/**
 * The fit engine (FR-023, SRS 11, UI 19).
 *
 * A fit is worked out by comparing what a role asks for with what the student's
 * profile actually shows. It is deterministic and explainable: every requirement
 * that is met names the skill, project, experience or qualification that meets
 * it, and every one that is not is a gap with a plain reason. A score is the
 * weighted share of requirements covered, and it is never shown without both
 * lists. A model may help find matches for requirements the rules cannot place,
 * but only by pointing at real profile items with a quote that is checked, and it
 * can never change a score on its own say-so.
 *
 * Nothing here is invented: a student with no evidence for a skill gets a gap,
 * not a guess.
 */

export const FIT_ENGINE_VERSION = 'fit-engine@1';

export type FitProficiency = 'AWARE' | 'FAMILIAR' | 'PROFICIENT' | 'ADVANCED';
export type FitBand = 'STRONG' | 'GOOD' | 'PARTIAL' | 'STRETCH';
export type FitStrength = 'STRONG' | 'GOOD' | 'PARTIAL';
export type FitEvidenceType = 'SKILL' | 'PROJECT' | 'EXPERIENCE' | 'EDUCATION';
export type FitRequirementKind =
  'SKILL' | 'QUALIFICATION' | 'EXPERIENCE' | 'RESPONSIBILITY' | 'ELIGIBILITY' | 'OTHER';

export const FIT_BANDS: Readonly<Record<FitBand, StatusDescriptor>> = {
  STRONG: {
    label: 'Strong alignment',
    icon: 'BadgeCheck',
    tone: 'success',
    hint: 'Your profile covers most of what this role asks for.',
  },
  GOOD: {
    label: 'Good alignment',
    icon: 'CircleCheck',
    tone: 'progress',
    hint: 'Your profile covers much of it, with some gaps.',
  },
  PARTIAL: {
    label: 'Partial alignment',
    icon: 'CircleDot',
    tone: 'warning',
    hint: 'Some of what it asks for is in your profile; several things are not.',
  },
  STRETCH: {
    label: 'A stretch',
    icon: 'Target',
    tone: 'neutral',
    hint: 'Little of what it asks for is in your profile yet.',
  },
};

export function bandFor(score: number): FitBand {
  if (score >= 80) return 'STRONG';
  if (score >= 60) return 'GOOD';
  if (score >= 40) return 'PARTIAL';
  return 'STRETCH';
}

// ---- inputs -----------------------------------------------------------------

export interface FitSkillInput {
  /** The catalogue skill id, which requirements are mapped onto (FR-022). */
  skillId: string;
  slug: string;
  name: string;
  aliases: readonly string[];
  proficiency: FitProficiency;
  yearsUsed: number | null;
  /** Projects and experiences the student linked as backing this skill (FR-003). */
  evidence: readonly { type: 'PROJECT' | 'EXPERIENCE'; id: string; name: string }[];
}

export interface FitProjectInput {
  id: string;
  name: string;
  description: string | null;
  stack: readonly string[];
  metrics: readonly string[];
}

export interface FitExperienceInput {
  id: string;
  organization: string;
  role: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
}

export interface FitProfileInput {
  degree: string | null;
  branch: string | null;
  graduationYear: number | null;
  cgpa: number | null;
  cgpaScale: number;
  preferredLocations: readonly string[];
  targetEmployment: 'INTERNSHIP' | 'FULL_TIME' | 'BOTH';
  skills: readonly FitSkillInput[];
  projects: readonly FitProjectInput[];
  experiences: readonly FitExperienceInput[];
}

export interface FitRequirementInput {
  id: string;
  label: string;
  rawText: string;
  kind: FitRequirementKind;
  isMandatory: boolean;
  minYears: number | null;
  skillId: string | null;
}

export interface FitOpportunityInput {
  type: string;
  location: string | null;
  workMode: string;
}

/** A match a model proposed for a requirement the rules could not place. Already checked against the profile. */
export interface AiFitMatch {
  requirementId: string;
  itemType: 'SKILL' | 'PROJECT' | 'EXPERIENCE';
  itemId: string;
  itemName: string;
  strength: 'GOOD' | 'PARTIAL';
  /** A passage from the profile item that supports it. */
  quote: string;
}

// ---- outputs ----------------------------------------------------------------

export interface FitEvidence {
  requirementId: string;
  requirement: string;
  rawText: string;
  kind: FitRequirementKind;
  isMandatory: boolean;
  strength: FitStrength;
  evidenceType: FitEvidenceType;
  evidenceId: string | null;
  evidenceName: string;
  /** One sentence: how this requirement is met. */
  how: string;
  /** A skill the student lists but nothing in their profile backs up. */
  unsupported: boolean;
  viaAi: boolean;
  quote: string | null;
}

export interface FitGap {
  requirementId: string;
  requirement: string;
  rawText: string;
  isMandatory: boolean;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  reason: string;
  suggestion: string;
}

export interface FitNote {
  kind: 'PREFERENCE' | 'CHECK' | 'INFO';
  text: string;
}

export interface FitResult {
  /** Null when the role lists too little to judge. */
  score: number | null;
  band: FitBand | null;
  /** How many requirements the score is worked out from. */
  scoredCount: number;
  evidence: FitEvidence[];
  gaps: FitGap[];
  notes: FitNote[];
  /** Skill requirements the rules could not place, which a model may be asked about. */
  unplaced: FitRequirementInput[];
}

/** Below this, a number would pretend to a precision the posting does not support. */
export const MIN_SCORED_REQUIREMENTS = 3;
const MANDATORY_WEIGHT = 3;

// ---- helpers ----------------------------------------------------------------

const squash = (s: string): string => s.toLowerCase().replace(/[.\s_-]+/g, '');
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PROFICIENCY_VALUE: Record<FitProficiency, number> = {
  AWARE: 0.3,
  FAMILIAR: 0.5,
  PROFICIENT: 0.8,
  ADVANCED: 1,
};
const PROFICIENCY_LABEL: Record<FitProficiency, string> = {
  AWARE: 'aware of it',
  FAMILIAR: 'familiar with it',
  PROFICIENT: 'proficient',
  ADVANCED: 'advanced',
};

function strengthOf(value: number): FitStrength {
  if (value >= 0.8) return 'STRONG';
  if (value >= 0.5) return 'GOOD';
  return 'PARTIAL';
}

function mentions(text: string | null, term: string): boolean {
  if (!text || term.length < 3) return false;
  return new RegExp(`(^|[^a-z0-9+#])${escapeRegExp(term)}($|[^a-z0-9+#])`, 'i').test(text);
}

function monthsBetween(start: Date, end: Date): number {
  return Math.max(0, (end.getTime() - start.getTime()) / (30.4375 * 86_400_000));
}

function totalExperienceMonths(experiences: readonly FitExperienceInput[], now: Date): number {
  return experiences.reduce((sum, e) => {
    if (!e.startDate) return sum;
    const end = e.isCurrent || !e.endDate ? now : new Date(e.endDate);
    return sum + monthsBetween(new Date(e.startDate), end);
  }, 0);
}

interface Scored {
  weight: number;
  value: number;
}

interface Placement {
  scored: Scored | null;
  evidence?: FitEvidence;
  gap?: FitGap;
  note?: FitNote;
  /** Extra gap alongside a partial match: how to make it stronger. */
  improve?: FitGap;
}

// ---- skill requirements -----------------------------------------------------

function skillPlacement(
  req: FitRequirementInput,
  profile: FitProfileInput,
  index: SkillIndex,
  ai: AiFitMatch | undefined,
): Placement | { unplaced: true } {
  const weight = req.isMandatory ? MANDATORY_WEIGHT : 1;
  const base = {
    requirementId: req.id,
    requirement: req.label,
    rawText: req.rawText,
    kind: req.kind,
    isMandatory: req.isMandatory,
  };

  // 1. A skill the student lists, by the catalogue id or by name and alias.
  const byId = req.skillId ? profile.skills.find((s) => s.skillId === req.skillId) : undefined;
  const hit = byId ?? profile.skills.find((s) => s.skillId === matchSkill(req.label, index)?.id);
  if (hit) {
    const supported = hit.evidence.length > 0;
    const value = PROFICIENCY_VALUE[hit.proficiency] * (supported ? 1 : 0.7);
    const first = hit.evidence[0];
    const evidence: FitEvidence = {
      ...base,
      strength: strengthOf(value),
      evidenceType: first ? first.type : 'SKILL',
      evidenceId: first ? first.id : hit.skillId,
      evidenceName: first ? first.name : hit.name,
      how: supported
        ? `You list ${hit.name} (${PROFICIENCY_LABEL[hit.proficiency]}), backed by ${hit.evidence
            .slice(0, 2)
            .map((e) => e.name)
            .join(' and ')}.`
        : `You list ${hit.name} (${PROFICIENCY_LABEL[hit.proficiency]}), but nothing in your profile backs it up yet.`,
      unsupported: !supported,
      viaAi: false,
      quote: null,
    };
    const improve: FitGap | undefined =
      !supported || value < 0.5
        ? {
            requirementId: req.id,
            requirement: req.label,
            rawText: req.rawText,
            isMandatory: req.isMandatory,
            severity: req.isMandatory ? 'MEDIUM' : 'LOW',
            reason: !supported
              ? `${hit.name} is on your profile with nothing to back it up.`
              : `Your level in ${hit.name} is "${hit.proficiency.toLowerCase()}".`,
            suggestion: !supported
              ? `Link a project or experience that shows ${hit.name}, so this counts as evidence.`
              : `Build or note something that shows more depth in ${hit.name} before you apply.`,
          }
        : undefined;
    return { scored: { weight, value }, evidence, improve };
  }

  // 2. Used in a project's stack, or mentioned in a project or experience.
  const key = normaliseSkillLabel(req.label);
  if (key.length >= 1) {
    const project = profile.projects.find((p) =>
      p.stack.some((s) => squash(normaliseSkillLabel(s)) === squash(key)),
    );
    if (project) {
      return {
        scored: { weight, value: 0.6 },
        evidence: {
          ...base,
          strength: 'GOOD',
          evidenceType: 'PROJECT',
          evidenceId: project.id,
          evidenceName: project.name,
          how: `${req.label} is in the stack of your project ${project.name}, though it is not listed as a skill.`,
          unsupported: false,
          viaAi: false,
          quote: null,
        },
        improve: {
          requirementId: req.id,
          requirement: req.label,
          rawText: req.rawText,
          isMandatory: req.isMandatory,
          severity: 'LOW',
          reason: `${req.label} appears in a project but not in your skills.`,
          suggestion: `Add ${req.label} to your skills and link ${project.name} as the evidence.`,
        },
      };
    }
    if (key.length >= 4) {
      const proj = profile.projects.find(
        (p) => mentions(p.description, key) || p.metrics.some((m) => mentions(m, key)),
      );
      const exp = profile.experiences.find(
        (e) => mentions(e.description, key) || mentions(e.role, key),
      );
      const found = proj ?? exp;
      if (found) {
        const isProject = Boolean(proj);
        const name = proj ? proj.name : (exp as FitExperienceInput).organization;
        return {
          scored: { weight, value: 0.45 },
          evidence: {
            ...base,
            strength: 'PARTIAL',
            evidenceType: isProject ? 'PROJECT' : 'EXPERIENCE',
            evidenceId: found.id,
            evidenceName: name,
            how: `${req.label} is mentioned in ${isProject ? 'your project' : 'your experience at'} ${name}.`,
            unsupported: false,
            viaAi: false,
            quote: null,
          },
        };
      }
    }
  }

  // 3. A match a model proposed and the profile confirmed.
  if (ai) {
    const value = ai.strength === 'GOOD' ? 0.55 : 0.3;
    return {
      scored: { weight, value },
      evidence: {
        ...base,
        strength: ai.strength,
        evidenceType: ai.itemType,
        evidenceId: ai.itemId,
        evidenceName: ai.itemName,
        how: `Your ${ai.itemType.toLowerCase()} ${ai.itemName} appears to cover this.`,
        unsupported: false,
        viaAi: true,
        quote: ai.quote,
      },
    };
  }

  return { unplaced: true };
}

function missingSkillGap(req: FitRequirementInput): FitGap {
  return {
    requirementId: req.id,
    requirement: req.label,
    rawText: req.rawText,
    isMandatory: req.isMandatory,
    severity: req.isMandatory ? 'HIGH' : 'LOW',
    reason: `${req.label} is not in your profile.`,
    suggestion: req.isMandatory
      ? `If you have used ${req.label}, add it with a project or experience that shows it. If not, it is worth learning before you apply, or being honest about in your outreach.`
      : `A plus rather than a must. If you have used ${req.label}, add it with the work that shows it.`,
  };
}

// ---- experience requirements ------------------------------------------------

function experiencePlacement(
  req: FitRequirementInput,
  profile: FitProfileInput,
  index: SkillIndex,
  now: Date,
): Placement {
  const weight = req.isMandatory ? MANDATORY_WEIGHT : 1;
  const base = {
    requirementId: req.id,
    requirement: req.label,
    rawText: req.rawText,
    kind: req.kind,
    isMandatory: req.isMandatory,
  };
  const years = req.minYears;
  if (years === null || years <= 0) {
    return {
      scored: null,
      note: {
        kind: 'CHECK',
        text: `${req.label}: no number of years is stated, so check this yourself.`,
      },
    };
  }

  // "2+ years of Java": the skill part, if there is one.
  const rest = req.label
    .replace(/\d+(\.\d+)?\+?\s*(years?|yrs?)/gi, ' ')
    .replace(/\b(of|in|with|experience|professional|working|hands-on|relevant)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const skill = rest
    ? profile.skills.find((s) => s.skillId === matchSkill(rest, index)?.id)
    : undefined;

  if (skill) {
    if (skill.yearsUsed === null) {
      return {
        scored: { weight, value: 0.4 },
        evidence: {
          ...base,
          strength: 'PARTIAL',
          evidenceType: 'SKILL',
          evidenceId: skill.skillId,
          evidenceName: skill.name,
          how: `You list ${skill.name}, but not how long you have used it. The role asks for ${years}+ years.`,
          unsupported: skill.evidence.length === 0,
          viaAi: false,
          quote: null,
        },
        improve: {
          requirementId: req.id,
          requirement: req.label,
          rawText: req.rawText,
          isMandatory: req.isMandatory,
          severity: 'LOW',
          reason: `Your years of ${skill.name} are not recorded.`,
          suggestion: `Add how long you have used ${skill.name} so this can be checked.`,
        },
      };
    }
    const ratio = Math.min(1, skill.yearsUsed / years);
    if (ratio >= 1) {
      return {
        scored: { weight, value: 1 },
        evidence: {
          ...base,
          strength: 'STRONG',
          evidenceType: 'SKILL',
          evidenceId: skill.skillId,
          evidenceName: skill.name,
          how: `You record ${skill.yearsUsed} years of ${skill.name}; the role asks for ${years}+.`,
          unsupported: false,
          viaAi: false,
          quote: null,
        },
      };
    }
    return {
      scored: { weight, value: ratio * 0.7 },
      evidence: {
        ...base,
        strength: strengthOf(ratio * 0.7),
        evidenceType: 'SKILL',
        evidenceId: skill.skillId,
        evidenceName: skill.name,
        how: `You record ${skill.yearsUsed} years of ${skill.name}; the role asks for ${years}+.`,
        unsupported: false,
        viaAi: false,
        quote: null,
      },
      improve: {
        requirementId: req.id,
        requirement: req.label,
        rawText: req.rawText,
        isMandatory: req.isMandatory,
        severity: req.isMandatory ? 'MEDIUM' : 'LOW',
        reason: `The role asks for ${years}+ years of ${skill.name}; you record ${skill.yearsUsed}.`,
        suggestion:
          'Short of the number on paper. Projects and internships still count for a lot, so lead with them.',
      },
    };
  }

  // Years of experience in general, from the experience section.
  const months = totalExperienceMonths(profile.experiences, now);
  const have = months / 12;
  if (rest === '' && have >= years) {
    return {
      scored: { weight, value: 1 },
      evidence: {
        ...base,
        strength: 'STRONG',
        evidenceType: 'EXPERIENCE',
        evidenceId: profile.experiences[0]?.id ?? null,
        evidenceName: 'Your experience',
        how: `Your experience adds up to about ${have.toFixed(1)} years.`,
        unsupported: false,
        viaAi: false,
        quote: null,
      },
    };
  }
  return {
    scored: { weight, value: rest === '' ? Math.min(1, have / years) * 0.6 : 0 },
    gap: {
      requirementId: req.id,
      requirement: req.label,
      rawText: req.rawText,
      isMandatory: req.isMandatory,
      severity: req.isMandatory ? 'HIGH' : 'LOW',
      reason:
        rest === ''
          ? `The role asks for ${years}+ years; your experience adds up to about ${have.toFixed(1)}.`
          : `The role asks for ${years}+ years of ${rest}, and it is not in your profile.`,
      suggestion:
        'Many student roles list years that the hiring team does not hold to. Projects and internships that show the skill are your best evidence.',
    },
  };
}

// ---- qualification and eligibility requirements ------------------------------

type Check = { status: 'MET' | 'NOT_MET' | 'UNKNOWN'; reason: string; name: string };

const BRANCH_WORDS: readonly [string, string][] = [
  ['computer science', 'cse'],
  ['computer engineering', 'cse'],
  ['information technology', 'it'],
  ['electronics and communication', 'ece'],
  ['electrical', 'ee'],
  ['mechanical', 'me'],
  ['civil', 'ce'],
  ['data science', 'ds'],
  ['artificial intelligence', 'aiml'],
];

function qualificationChecks(
  req: FitRequirementInput,
  profile: FitProfileInput,
  now: Date,
): Check[] {
  const text = `${req.label}. ${req.rawText}`.toLowerCase();
  const checks: Check[] = [];

  // CGPA or percentage.
  const cgpa =
    /(?:cgpa|gpa|percentage|aggregate|marks)\D{0,30}?(\d+(?:\.\d+)?)/.exec(text) ??
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:cgpa|gpa|%)/.exec(text);
  if (cgpa?.[1]) {
    const need = Number(cgpa[1]);
    const need10 = need > 10 ? need / 10 : need;
    if (profile.cgpa === null) {
      checks.push({
        status: 'UNKNOWN',
        reason: 'Add your CGPA to your profile so this can be checked.',
        name: 'CGPA',
      });
    } else {
      const have10 = (profile.cgpa / profile.cgpaScale) * 10;
      checks.push(
        have10 >= need10
          ? {
              status: 'MET',
              reason: `Your CGPA is ${profile.cgpa} out of ${profile.cgpaScale}.`,
              name: `CGPA ${profile.cgpa}/${profile.cgpaScale}`,
            }
          : {
              status: 'NOT_MET',
              reason: `The role asks for ${need} and your CGPA is ${profile.cgpa} out of ${profile.cgpaScale}.`,
              name: `CGPA ${profile.cgpa}/${profile.cgpaScale}`,
            },
      );
    }
  }

  // Graduation year.
  const grad =
    /(?:class of|batch of|batch|graduat\w*|pass(?:ing)?[- ]?out)\D{0,25}((?:20\d\d)(?:[^a-z0-9]{1,6}(?:20)?\d\d)*)/.exec(
      text,
    );
  if (grad?.[1]) {
    const years = [...grad[1].matchAll(/20\d\d/g)].map((m) => Number(m[0]));
    if (profile.graduationYear === null) {
      checks.push({
        status: 'UNKNOWN',
        reason: 'Add your graduation year to your profile so this can be checked.',
        name: 'Graduation year',
      });
    } else if (years.length > 0) {
      checks.push(
        years.includes(profile.graduationYear)
          ? {
              status: 'MET',
              reason: `You graduate in ${profile.graduationYear}.`,
              name: `Class of ${profile.graduationYear}`,
            }
          : {
              status: 'NOT_MET',
              reason: `The role is for ${years.join(', ')} and you graduate in ${profile.graduationYear}.`,
              name: `Class of ${profile.graduationYear}`,
            },
      );
    }
  }

  // Final year, or "currently pursuing".
  if (/final[- ]year|pre-?final|currently (?:pursuing|in)|pursuing a/.test(text) && !grad?.[1]) {
    if (profile.graduationYear === null) {
      checks.push({
        status: 'UNKNOWN',
        reason: 'Add your graduation year to your profile so this can be checked.',
        name: 'Graduation year',
      });
    } else {
      const ahead = profile.graduationYear - now.getFullYear();
      checks.push(
        ahead >= 0 && ahead <= 2
          ? {
              status: 'MET',
              reason: `You graduate in ${profile.graduationYear}, so you are still studying.`,
              name: `Class of ${profile.graduationYear}`,
            }
          : {
              status: 'NOT_MET',
              reason: `You graduate in ${profile.graduationYear}.`,
              name: `Class of ${profile.graduationYear}`,
            },
      );
    }
  }

  // Branch and degree.
  const wanted = BRANCH_WORDS.filter(([word]) => text.includes(word)).map(([, key]) => key);
  const shortKeys = ['cse', 'ece', 'eee', 'aiml'].filter((k) =>
    new RegExp(`\\b${k}\\b`).test(text),
  );
  const all = [...new Set([...wanted, ...shortKeys])];
  if (all.length > 0) {
    if (!profile.branch) {
      checks.push({
        status: 'UNKNOWN',
        reason: 'Add your branch to your profile so this can be checked.',
        name: 'Branch',
      });
    } else if (all.some((k) => sameBranch(profile.branch as string, k))) {
      checks.push({
        status: 'MET',
        reason: `Your branch is ${profile.branch}.`,
        name: profile.branch,
      });
    } else if (/related|similar|equivalent|allied/.test(text)) {
      checks.push({
        status: 'UNKNOWN',
        reason: `The role names ${all.join(', ')} or a related field, and your branch is ${profile.branch}. Check whether it counts.`,
        name: profile.branch,
      });
    } else {
      checks.push({
        status: 'NOT_MET',
        reason: `The role names ${all.join(', ')} and your branch is ${profile.branch}.`,
        name: profile.branch,
      });
    }
  }
  if (/b\.?\s?tech|b\.?\s?e\b|bachelor/.test(text) && profile.degree) {
    const ok = /b\.?\s?tech|b\.?\s?e\b|bachelor|b\.?\s?sc/i.test(profile.degree);
    checks.push(
      ok
        ? { status: 'MET', reason: `Your degree is ${profile.degree}.`, name: profile.degree }
        : {
            status: 'UNKNOWN',
            reason: `The role asks for a bachelor's degree and yours is ${profile.degree}. Check whether it counts.`,
            name: profile.degree,
          },
    );
  }
  return checks;
}

function qualificationPlacement(
  req: FitRequirementInput,
  profile: FitProfileInput,
  now: Date,
): Placement {
  const weight = req.isMandatory ? MANDATORY_WEIGHT : 1;
  const checks = qualificationChecks(req, profile, now);
  const base = {
    requirementId: req.id,
    requirement: req.label,
    rawText: req.rawText,
    kind: req.kind,
    isMandatory: req.isMandatory,
  };
  if (checks.length === 0 || checks.every((c) => c.status === 'UNKNOWN')) {
    const why = checks[0]?.reason ?? 'ColdPrep cannot check this from your profile.';
    return { scored: null, note: { kind: 'CHECK', text: `${req.label}: ${why}` } };
  }
  const failed = checks.find((c) => c.status === 'NOT_MET');
  if (failed) {
    return {
      scored: { weight, value: 0 },
      gap: {
        requirementId: req.id,
        requirement: req.label,
        rawText: req.rawText,
        isMandatory: req.isMandatory,
        severity: req.isMandatory ? 'HIGH' : 'LOW',
        reason: failed.reason,
        suggestion: 'Check the eligibility on the posting before you spend time applying.',
      },
    };
  }
  const met = checks.filter((c) => c.status === 'MET');
  return {
    scored: { weight, value: 1 },
    evidence: {
      ...base,
      strength: 'STRONG',
      evidenceType: 'EDUCATION',
      evidenceId: null,
      evidenceName: met.map((c) => c.name).join(', '),
      how: met.map((c) => c.reason).join(' '),
      unsupported: false,
      viaAi: false,
      quote: null,
    },
    note: checks.some((c) => c.status === 'UNKNOWN')
      ? {
          kind: 'CHECK',
          text: `${req.label}: ${checks.find((c) => c.status === 'UNKNOWN')?.reason}`,
        }
      : undefined,
  };
}

// ---- preferences (shown, not scored) ----------------------------------------

function preferenceNotes(profile: FitProfileInput, opp: FitOpportunityInput): FitNote[] {
  const notes: FitNote[] = [];
  const isInternship = opp.type === 'INTERNSHIP' || opp.type === 'INTERNSHIP_PLUS_PPO';
  if (profile.targetEmployment === 'FULL_TIME' && isInternship) {
    notes.push({
      kind: 'PREFERENCE',
      text: 'This is an internship, and you said you are looking for full-time roles.',
    });
  } else if (profile.targetEmployment === 'INTERNSHIP' && opp.type === 'FULL_TIME') {
    notes.push({
      kind: 'PREFERENCE',
      text: 'This is a full-time role, and you said you are looking for internships.',
    });
  }
  if (opp.workMode === 'REMOTE') {
    notes.push({ kind: 'INFO', text: 'This role is remote.' });
  } else if (opp.location && profile.preferredLocations.length > 0) {
    const place = profile.preferredLocations.find(
      (p) =>
        opp.location?.toLowerCase().includes(p.toLowerCase()) ||
        p.toLowerCase().includes(opp.location?.toLowerCase() ?? '#'),
    );
    notes.push(
      place
        ? { kind: 'INFO', text: `It is in ${opp.location}, one of your preferred places.` }
        : {
            kind: 'PREFERENCE',
            text: `It is in ${opp.location}; your preferred places are ${profile.preferredLocations.join(', ')}.`,
          },
    );
  }
  return notes;
}

// ---- the assessment ---------------------------------------------------------

export interface AssessInput {
  profile: FitProfileInput;
  requirements: readonly FitRequirementInput[];
  opportunity: FitOpportunityInput;
  /** Matches already checked against the profile, for requirements the rules could not place. */
  aiMatches?: readonly AiFitMatch[];
  now?: Date;
}

export function assessFit(input: AssessInput): FitResult {
  const { profile, requirements, opportunity } = input;
  const now = input.now ?? new Date();
  const index = buildSkillIndex(
    profile.skills.map((s) => ({ id: s.skillId, slug: s.slug, name: s.name, aliases: s.aliases })),
  );
  const aiBy = new Map((input.aiMatches ?? []).map((m) => [m.requirementId, m]));

  const evidence: FitEvidence[] = [];
  const gaps: FitGap[] = [];
  const notes: FitNote[] = [];
  const unplaced: FitRequirementInput[] = [];
  let sumWeight = 0;
  let sumValue = 0;
  let scoredCount = 0;

  const take = (p: Placement): void => {
    if (p.evidence) evidence.push(p.evidence);
    if (p.gap) gaps.push(p.gap);
    if (p.improve) gaps.push(p.improve);
    if (p.note) notes.push(p.note);
    if (p.scored) {
      sumWeight += p.scored.weight;
      sumValue += p.scored.weight * p.scored.value;
      scoredCount += 1;
    }
  };

  for (const req of requirements) {
    switch (req.kind) {
      case 'SKILL': {
        const result = skillPlacement(req, profile, index, aiBy.get(req.id));
        if ('unplaced' in result) {
          unplaced.push(req);
          take({
            scored: { weight: req.isMandatory ? MANDATORY_WEIGHT : 1, value: 0 },
            gap: missingSkillGap(req),
          });
        } else {
          take(result);
        }
        break;
      }
      case 'EXPERIENCE':
        take(experiencePlacement(req, profile, index, now));
        break;
      case 'QUALIFICATION':
      case 'ELIGIBILITY':
        take(qualificationPlacement(req, profile, now));
        break;
      default:
        // Responsibilities and other text describe the work; they are not a test of the student.
        break;
    }
  }

  notes.push(...preferenceNotes(profile, opportunity));

  const score =
    scoredCount >= MIN_SCORED_REQUIREMENTS && sumWeight > 0
      ? Math.round((100 * sumValue) / sumWeight)
      : null;

  const severityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
  gaps.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const strengthRank = { STRONG: 0, GOOD: 1, PARTIAL: 2 } as const;
  evidence.sort(
    (a, b) =>
      Number(b.isMandatory) - Number(a.isMandatory) ||
      strengthRank[a.strength] - strengthRank[b.strength],
  );

  return {
    score,
    band: score === null ? null : bandFor(score),
    scoredCount,
    evidence,
    gaps,
    notes,
    unplaced,
  };
}

/** The plain sentence that reads a result, used when no model is asked or it fails. */
export function describeFit(result: FitResult): string {
  if (result.score === null || result.band === null) {
    return 'This role lists too few requirements to judge a fit. Add the requirements, or read the posting again.';
  }
  const covered = result.evidence.filter(
    (e) =>
      e.kind === 'SKILL' ||
      e.kind === 'EXPERIENCE' ||
      e.kind === 'QUALIFICATION' ||
      e.kind === 'ELIGIBILITY',
  ).length;
  const top = result.gaps.find((g) => g.severity === 'HIGH');
  const lead = `${FIT_BANDS[result.band].label}: your profile has something for ${covered} of the ${result.scoredCount} requirements that can be checked.`;
  if (top) return `${lead} The biggest gap is ${top.requirement}.`;
  const weak = result.gaps[0];
  return weak
    ? `${lead} Worth strengthening: ${weak.requirement}.`
    : `${lead} Nothing important is missing.`;
}

/** True when a fit was worked out from different inputs than the ones now. */
export const FIT_STALE_HINT = 'Your profile or this role has changed since this was worked out.';
