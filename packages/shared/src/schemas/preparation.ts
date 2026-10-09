import { z } from 'zod';
import { MAX_TARGET_MINUTES, MIN_TARGET_MINUTES, ROUND_KINDS } from '../preparation';
import { idSchema } from './common';

/** Preparation requests (FR-060, FR-061). Everything is checked here, before it is stored. */

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  text(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const minutes = z
  .number()
  .int('Use whole minutes.')
  .min(MIN_TARGET_MINUTES, `At least ${MIN_TARGET_MINUTES} minutes.`)
  .max(MAX_TARGET_MINUTES, `At most ${MAX_TARGET_MINUTES} minutes.`);

/** A new plan, for a company, an application, or just a kind of round. */
export const createPlanSchema = z.object({
  title: optionalText(120),
  roundKind: z.enum(ROUND_KINDS).default('GENERAL'),
  applicationId: idSchema.optional(),
  companyId: idSchema.optional(),
  targetDate: z.iso.datetime({ offset: true }).optional(),
  roleFocus: optionalText(160),
  /** Left out, the plan starts with the topics its kind of round calls for. */
  topicIds: z.array(idSchema).max(60).optional(),
});
export type CreatePlanInput = z.infer<typeof createPlanSchema>;

export const updatePlanSchema = z.object({
  title: text(120).min(1, 'Give the plan a name.').optional(),
  status: z.enum(['ACTIVE', 'COMPLETED', 'PAUSED', 'ARCHIVED']).optional(),
  targetDate: z.iso.datetime({ offset: true }).nullable().optional(),
  roleFocus: text(160).nullable().optional(),
  notes: text(2000).nullable().optional(),
});
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;

export const addPlanTopicSchema = z.object({
  topicId: idSchema,
  targetMinutes: minutes.optional(),
});
export type AddPlanTopicInput = z.infer<typeof addPlanTopicSchema>;

export const updateTopicProgressSchema = z.object({
  targetMinutes: minutes.optional(),
  confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']).nullable().optional(),
});
export type UpdateTopicProgressInput = z.infer<typeof updateTopicProgressSchema>;

export const checklistItemSchema = z.object({ label: text(160).min(1, 'Write what to do.') });
export type ChecklistItemInput = z.infer<typeof checklistItemSchema>;

export const updateChecklistItemSchema = z.object({
  label: text(160).min(1, 'Write what to do.').optional(),
  isDone: z.boolean().optional(),
});
export type UpdateChecklistItemInput = z.infer<typeof updateChecklistItemSchema>;

/** Time studied on one topic of a plan. */
export const logStudySchema = z.object({
  topicId: idSchema,
  minutes: z.number().int().min(1, 'At least a minute.').max(600, 'At most ten hours at once.'),
  notes: optionalText(500),
});
export type LogStudyInput = z.infer<typeof logStudySchema>;

/** Which plans to show for a company or an application. */
export const plansForSchema = z
  .object({ applicationId: idSchema.optional(), companyId: idSchema.optional() })
  .refine((v) => v.applicationId || v.companyId, { message: 'Say which application or company.' });
export type PlansForQuery = z.infer<typeof plansForSchema>;
