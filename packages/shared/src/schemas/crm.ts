import { z } from 'zod';
import {
  APPLICATION_CHANNELS,
  APPLICATION_STAGES,
  CALENDAR_EVENT_CATEGORIES,
  OPPORTUNITY_TYPES,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  WORK_MODES,
} from '../enums';
import { domainSchema, emailSchema, httpUrlSchema, idSchema } from './common';

/**
 * Company, contact, opportunity and application inputs (FR-020 manual path,
 * FR-015). One schema validates the form and the API request.
 *
 * Everything here is *user-entered*, so it is stored as confirmed. Facts that
 * come from ingestion in step 3.1 carry source and confidence instead.
 */

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  text(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));
const optionalUrl = z
  .union([httpUrlSchema, z.literal('')])
  .optional()
  .transform((v) => (v === '' ? undefined : v));
const optionalDomain = z
  .union([domainSchema, z.literal('')])
  .optional()
  .transform((v) => (v === '' ? undefined : v));

export const companySchema = z.object({
  name: text(160).min(1, 'Name the company.'),
  /** The duplicate-prevention key (step 1.3). Normalised by `domainSchema`. */
  domain: optionalDomain,
  websiteUrl: optionalUrl,
  careersUrl: optionalUrl,
  industry: optional(120),
  headquarters: optional(120),
  sizeLabel: optional(60),
  description: optional(2000),
});
export type CompanyInput = z.infer<typeof companySchema>;

export const contactSchema = z.object({
  name: text(160).min(1, 'Name the contact.'),
  role: optional(160),
  email: z
    .union([emailSchema, z.literal('')])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  phone: optional(40),
  /** A link the student pasted. ColdPrep never reads LinkedIn (SRS §2.5). */
  linkedinUrl: optionalUrl,
  notes: optional(1000),
});
export type ContactInput = z.infer<typeof contactSchema>;

export const opportunitySchema = z.object({
  companyId: idSchema,
  title: text(200).min(1, 'Give the role a title.'),
  type: z.enum(OPPORTUNITY_TYPES),
  workMode: z.enum(WORK_MODES).default('UNKNOWN'),
  location: optional(120),
  description: optional(8000),
  stipendText: optional(120),
  ctcText: optional(120),
  applyUrl: optionalUrl,
  sourceUrl: optionalUrl,
  closesAt: z.iso.date().optional(),
});
export type OpportunityInput = z.infer<typeof opportunitySchema>;

/** Creates an application for an existing opportunity. */
export const createApplicationSchema = z.object({
  opportunityId: idSchema,
  channel: z.enum(APPLICATION_CHANNELS).default('OFF_CAMPUS'),
  stage: z.enum(APPLICATION_STAGES).default('DISCOVERED'),
  notes: optional(2000),
});
export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;

/**
 * Moves an application. A backward move or a move out of a terminal stage is a
 * correction (NFR-015), and the API refuses to record one without saying so —
 * `confirmCorrection` makes that an explicit choice rather than a side effect.
 */
export const changeStageSchema = z.object({
  toStage: z.enum(APPLICATION_STAGES),
  note: optional(500),
  /** When it really happened, which the student can backdate. */
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  confirmCorrection: z.boolean().default(false),
});
export type ChangeStageInput = z.infer<typeof changeStageSchema>;

export const noteSchema = z.object({ body: text(4000).min(1, 'Write something first.') });
export type NoteInput = z.infer<typeof noteSchema>;

export const applicationListQuerySchema = z.object({
  channel: z.enum(APPLICATION_CHANNELS).optional(),
  stage: z.enum(APPLICATION_STAGES).optional(),
  search: z.string().trim().max(100).optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
export type ApplicationListQuery = z.infer<typeof applicationListQuerySchema>;

/**
 * Quick-add inputs (NFR-011, step 1.4). Deliberately small: the full calendar and
 * task screens arrive in 2.2 and 2.3 and extend these, they do not replace them.
 */
export const quickEventSchema = z.object({
  title: text(160).min(1, 'Give the event a title.'),
  category: z.enum(CALENDAR_EVENT_CATEGORIES),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).optional(),
  location: optional(160),
  meetingUrl: optionalUrl,
  applicationId: idSchema.optional(),
});
export type QuickEventInput = z.infer<typeof quickEventSchema>;

export const quickTaskSchema = z.object({
  title: text(200).min(1, 'What needs doing?'),
  category: z.enum(TASK_CATEGORIES).default('OTHER'),
  priority: z.enum(TASK_PRIORITIES).default('SHOULD_DO'),
  estimateMinutes: z.coerce.number().int().min(5).max(600).optional(),
  dueAt: z.iso.datetime({ offset: true }).optional(),
  applicationId: idSchema.optional(),
  companyId: idSchema.optional(),
});
export type QuickTaskInput = z.infer<typeof quickTaskSchema>;
