import { z } from 'zod';
import {
  PROFICIENCY_LEVELS,
  SKILL_CATEGORIES,
  TARGET_EMPLOYMENT_TYPES,
  TARGET_ROLE_CATEGORIES,
} from '../enums';
import { idSchema } from './common';

/**
 * Profile schemas (FR-002, FR-003).
 *
 * One definition validates the form in the browser and the request on the API,
 * so the two cannot drift. Everything here is *user-authored* content: the
 * resume extraction schema in `resume.ts` is separate on purpose, because
 * model output is held to a stricter standard and never written directly.
 */

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  text(max)
    .optional()
    .transform((value) => (value === '' ? undefined : value));

const monthSchema = z.iso.date().optional();

export const studentProfileSchema = z.object({
  college: optionalText(200),
  degree: optionalText(120),
  branch: optionalText(120),
  graduationYear: z.coerce.number().int().min(2000).max(2100).optional(),
  /** Stored with its scale so a 10-point CGPA is never compared with a 4-point one. */
  cgpa: z.coerce.number().min(0).max(100).optional(),
  cgpaScale: z.coerce.number().positive().max(100).default(10),
  activeBacklogs: z.coerce.number().int().min(0).max(50).default(0),
  totalBacklogs: z.coerce.number().int().min(0).max(100).default(0),
  targetEmployment: z.enum(TARGET_EMPLOYMENT_TYPES).default('BOTH'),
  preferredLocations: z.array(text(80)).max(20).default([]),
  headline: optionalText(160),
  summary: optionalText(1200),
  phone: optionalText(30),
  githubUrl: optionalText(300),
  linkedinUrl: optionalText(300),
  portfolioUrl: optionalText(300),
});
export type StudentProfileInput = z.infer<typeof studentProfileSchema>;

export const updateProfileSchema = studentProfileSchema.partial();

export const educationSchema = z.object({
  institution: text(200).min(1, 'Add the institution.'),
  degree: optionalText(120),
  branch: optionalText(120),
  startDate: monthSchema,
  endDate: monthSchema,
  score: optionalText(60),
  isCurrent: z.boolean().default(false),
});
export type EducationInput = z.infer<typeof educationSchema>;

export const projectSchema = z.object({
  name: text(160).min(1, 'Give the project a name.'),
  description: optionalText(2000),
  stack: z.array(text(60)).max(30).default([]),
  /**
   * Outcomes the email generator is allowed to quote (SRS 11). Kept as a
   * separate list so generated text can only cite a number the student wrote.
   */
  metrics: z.array(text(200)).max(10).default([]),
  repoUrl: optionalText(300),
  liveUrl: optionalText(300),
  startDate: monthSchema,
  endDate: monthSchema,
  isHighlighted: z.boolean().default(false),
});
export type ProjectInput = z.infer<typeof projectSchema>;

export const experienceSchema = z.object({
  organization: text(200).min(1, 'Add the organisation.'),
  role: text(160).min(1, 'Add your role.'),
  location: optionalText(120),
  description: optionalText(2000),
  startDate: monthSchema,
  endDate: monthSchema,
  isCurrent: z.boolean().default(false),
});
export type ExperienceInput = z.infer<typeof experienceSchema>;

export const targetRoleSchema = z.object({
  title: text(120).min(1, 'Name the role.'),
  category: z.enum(TARGET_ROLE_CATEGORIES),
  isActive: z.boolean().default(true),
});
export type TargetRoleInput = z.infer<typeof targetRoleSchema>;

/**
 * FR-003: a skill with a proficiency level and the evidence behind it.
 *
 * `skillName` rather than a skill id, so the student types "react" and the
 * server resolves it to the catalogue row (or creates one). Evidence ids are
 * checked for ownership on the server — a skill cannot cite someone else's
 * project.
 */
export const studentSkillSchema = z.object({
  skillName: text(80).min(1, 'Name the skill.'),
  category: z.enum(SKILL_CATEGORIES).optional(),
  proficiency: z.enum(PROFICIENCY_LEVELS),
  note: optionalText(400),
  yearsUsed: z.coerce.number().min(0).max(50).optional(),
  isHighlighted: z.boolean().default(false),
  projectIds: z.array(idSchema).max(20).default([]),
  experienceIds: z.array(idSchema).max(20).default([]),
});
export type StudentSkillInput = z.infer<typeof studentSkillSchema>;

/** The student's own view of how complete their profile is (UI §45). */
export const profileSummarySchema = z.object({
  skillCount: z.number().int(),
  projectCount: z.number().int(),
  experienceCount: z.number().int(),
  educationCount: z.number().int(),
  targetRoleCount: z.number().int(),
  /** Skills claimed with no project or experience behind them (FR-003). */
  unsupportedSkillCount: z.number().int(),
  hasResume: z.boolean(),
});
export type ProfileSummary = z.infer<typeof profileSummarySchema>;

/** Onboarding step names, in order (UI §44). */
export const ONBOARDING_STEPS = ['about', 'targets', 'resume', 'connect'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];
