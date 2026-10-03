import { z } from 'zod';
import { PROFICIENCY_LEVELS } from '../enums';

/**
 * What a model is allowed to hand back from a resume (FR-005, SRS §11).
 *
 * This is the *output contract* for the extraction prompt, and it is stricter
 * than the profile schemas on purpose. Model output is untrusted: it is
 * validated against this, shown to the student for review, and only the parts
 * they confirm are copied into the profile schemas. Nothing here is ever
 * written to the profile directly.
 *
 * Every field is bounded. A hostile resume cannot make the model return a
 * megabyte of text that then lands in the database.
 */

const line = (max: number) => z.string().trim().min(1).max(max);

export const extractedSkillSchema = z.object({
  name: line(80),
  /**
   * Proficiency is a *suggestion* inferred from how the resume uses the skill.
   * The review screen lets the student change it, and FR-003 still requires
   * evidence before it counts for anything.
   */
  suggestedProficiency: z.enum(PROFICIENCY_LEVELS),
  /** The resume text this was read from, so the student can check it. */
  sourceQuote: line(240),
});

export const extractedProjectSchema = z.object({
  name: line(160),
  description: z.string().trim().max(1500).optional(),
  stack: z.array(line(60)).max(20).default([]),
  /** Only numbers and outcomes that appear in the resume text. */
  metrics: z.array(line(200)).max(8).default([]),
  sourceQuote: line(240),
});

export const extractedExperienceSchema = z.object({
  organization: line(200),
  role: line(160),
  location: z.string().trim().max(120).optional(),
  description: z.string().trim().max(1500).optional(),
  startDate: z.string().trim().max(20).optional(),
  endDate: z.string().trim().max(20).optional(),
  isCurrent: z.boolean().default(false),
  sourceQuote: line(240),
});

export const extractedEducationSchema = z.object({
  institution: line(200),
  degree: z.string().trim().max(120).optional(),
  branch: z.string().trim().max(120).optional(),
  score: z.string().trim().max(60).optional(),
  startDate: z.string().trim().max(20).optional(),
  endDate: z.string().trim().max(20).optional(),
  sourceQuote: line(240),
});

export const resumeExtractionSchema = z.object({
  skills: z.array(extractedSkillSchema).max(80),
  projects: z.array(extractedProjectSchema).max(20),
  experiences: z.array(extractedExperienceSchema).max(20),
  education: z.array(extractedEducationSchema).max(10),
});
export type ResumeExtraction = z.infer<typeof resumeExtractionSchema>;

/**
 * What the review screen sends back: the extraction after the student has
 * ticked, edited and removed rows. Only `accepted` items are written (FR-005).
 */
export const confirmResumeSchema = z.object({
  skills: z
    .array(
      z.object({
        name: line(80),
        proficiency: z.enum(PROFICIENCY_LEVELS),
      }),
    )
    .max(80)
    .default([]),
  projects: z
    .array(
      z.object({
        name: line(160),
        description: z.string().trim().max(2000).optional(),
        stack: z.array(line(60)).max(30).default([]),
        metrics: z.array(line(200)).max(10).default([]),
      }),
    )
    .max(20)
    .default([]),
  experiences: z
    .array(
      z.object({
        organization: line(200),
        role: line(160),
        location: z.string().trim().max(120).optional(),
        description: z.string().trim().max(2000).optional(),
        isCurrent: z.boolean().default(false),
      }),
    )
    .max(20)
    .default([]),
  education: z
    .array(
      z.object({
        institution: line(200),
        degree: z.string().trim().max(120).optional(),
        branch: z.string().trim().max(120).optional(),
        score: z.string().trim().max(60).optional(),
      }),
    )
    .max(10)
    .default([]),
});
export type ConfirmResumeInput = z.infer<typeof confirmResumeSchema>;

/** Upload limits (SRS §7: size and type restricted). Shared so the UI can pre-check. */
export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
export const RESUME_ALLOWED_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;
