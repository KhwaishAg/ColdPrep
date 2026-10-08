import { z } from 'zod';
import { idSchema } from './common';

/**
 * Outreach drafts (FR-024, FR-025). The model's output is clipped and defaulted,
 * never trusted: it is checked against the approved facts before it is used.
 */

const clip = (max: number) => z.string().transform((s) => s.trim().slice(0, max));

/** What the model returns for a draft. */
export const emailDraftSchema = z.object({
  subject: clip(200),
  body: clip(4000),
  /** Keys of the approved facts it drew on, exactly as given. */
  usedFacts: z
    .array(clip(80))
    .nullish()
    .transform((v) => (v ?? []).slice(0, 40)),
});
export type EmailDraftOutput = z.infer<typeof emailDraftSchema>;

/** Asks for a new draft, or a new version of an existing one. */
export const draftRequestSchema = z
  .object({
    /** A new draft for this role (its company comes with it). */
    opportunityId: idSchema.optional(),
    /** A new draft to a company with no particular role. */
    companyId: idSchema.optional(),
    contactId: idSchema.optional(),
    /** A new version of this draft. */
    outreachId: idSchema.optional(),
    /** Off writes the plain draft from the facts, with no model. */
    useAi: z.boolean().default(true),
    /**
     * What the student wants the email to focus on or sound like, in their own words.
     * Left out keeps what was said before; empty clears it.
     */
    guidance: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().max(600, 'Keep the note under 600 characters.'))
      .optional(),
  })
  .refine((v) => v.outreachId || v.opportunityId || v.companyId, {
    message: 'Say which company or role the email is for.',
  });
export type DraftRequest = z.infer<typeof draftRequestSchema>;

/** The student's own edit. */
export const updateDraftSchema = z.object({
  subject: z.string().trim().max(200),
  body: z.string().max(8000),
});
export type UpdateDraftInput = z.infer<typeof updateDraftSchema>;

/** Changes who the email is to. Null means no one in particular yet. */
export const setRecipientSchema = z.object({
  contactId: idSchema.nullable(),
});
export type SetRecipientInput = z.infer<typeof setRecipientSchema>;

/** Attaches the student's resume to an email. Left out, their main resume. */
export const attachResumeSchema = z.object({
  resumeId: idSchema.optional(),
});
export type AttachResumeInput = z.infer<typeof attachResumeSchema>;

/** The confirmation the student gave, from the step before. Nothing is sent without it. */
export const sendRequestSchema = z.object({
  token: z.string().min(20).max(2000),
});
export type SendRequestInput = z.infer<typeof sendRequestSchema>;
