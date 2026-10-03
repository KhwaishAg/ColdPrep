import { z } from 'zod';
import {
  ATTENDANCE_STATUSES,
  CAMPUS_EVENT_TYPES,
  ELIGIBILITY_RULE_TYPES,
  OPPORTUNITY_TYPES,
  STAGE_OUTCOMES,
} from '../enums';
import { domainSchema, httpUrlSchema, idSchema } from './common';

/**
 * Campus drive inputs (FR-010 to FR-015). One schema validates the form and the
 * API request. Everything is user-entered, so it is stored as confirmed.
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
const optionalDate = z
  .union([z.iso.date(), z.literal('')])
  .optional()
  .transform((v) => (v === '' ? undefined : v));

/**
 * One eligibility rule as the form sends it. Which fields matter depends on
 * `type`; `superRefine` says which are missing in words a student can act on.
 */
export const eligibilityRuleSchema = z
  .object({
    type: z.enum(ELIGIBILITY_RULE_TYPES),
    min: z.coerce.number().min(0).max(100).optional(),
    scale: z.coerce.number().positive().max(100).optional(),
    branches: z.array(text(80).min(1)).max(20).optional(),
    years: z.array(z.coerce.number().int().min(2000).max(2100)).max(6).optional(),
    max: z.coerce.number().int().min(0).max(50).optional(),
    description: optional(200),
  })
  .superRefine((rule, ctx) => {
    const need = (ok: boolean, path: string, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: [path], message });
    };
    switch (rule.type) {
      case 'MIN_CGPA':
        need(rule.min !== undefined, 'min', 'Say the minimum CGPA.');
        break;
      case 'ALLOWED_BRANCHES':
        need((rule.branches?.length ?? 0) > 0, 'branches', 'List at least one branch.');
        break;
      case 'GRADUATION_YEAR':
        need((rule.years?.length ?? 0) > 0, 'years', 'List at least one graduation year.');
        break;
      case 'MAX_ACTIVE_BACKLOGS':
      case 'MAX_TOTAL_BACKLOGS':
        need(rule.max !== undefined, 'max', 'Say how many are allowed (0 for none).');
        break;
      case 'CUSTOM':
        need(Boolean(rule.description), 'description', 'Describe the requirement.');
        break;
      default:
        break;
    }
  });
export type EligibilityRuleInput = z.infer<typeof eligibilityRuleSchema>;

/** The stored `config` for a rule, with only the fields its type uses. */
export function ruleConfigOf(rule: EligibilityRuleInput): Record<string, unknown> {
  switch (rule.type) {
    case 'MIN_CGPA':
      return { min: rule.min, scale: rule.scale ?? 10 };
    case 'ALLOWED_BRANCHES':
      return { branches: rule.branches };
    case 'GRADUATION_YEAR':
      return { years: rule.years };
    case 'MAX_ACTIVE_BACKLOGS':
    case 'MAX_TOTAL_BACKLOGS':
      return { max: rule.max };
    case 'GENDER_SPECIFIC_DRIVE':
    case 'CUSTOM':
      return { description: rule.description ?? '', confirmed: false };
    case 'NO_EXISTING_OFFER':
      return {};
  }
}

export const confirmRuleSchema = z.object({ confirmed: z.boolean() });
export type ConfirmRuleInput = z.infer<typeof confirmRuleSchema>;

const driveFields = {
  /** The role the drive is for, which becomes the opportunity title. */
  role: text(200).min(1, 'Name the role.'),
  type: z.enum(OPPORTUNITY_TYPES),
  driveDate: optionalDate,
  registrationOpensAt: optionalDate,
  registrationClosesAt: optionalDate,
  locationText: optional(160),
  compensationText: optional(160),
  bondText: optional(160),
  reference: optional(80),
  /** Pasted from the placement cell. Untrusted text: stored, never followed (SRS §8). */
  noticeText: optional(8000),
  noticeUrl: optionalUrl,
};

export const createDriveSchema = z
  .object({
    companyId: idSchema.optional(),
    companyName: optional(160),
    domain: optionalDomain,
    ...driveFields,
    type: z.enum(OPPORTUNITY_TYPES).default('FULL_TIME'),
    rules: z.array(eligibilityRuleSchema).max(12).default([]),
  })
  .refine((v) => Boolean(v.companyId) || Boolean(v.companyName), {
    path: ['companyName'],
    message: 'Name the company.',
  });
export type CreateDriveInput = z.infer<typeof createDriveSchema>;

/**
 * Edits send every field, and an empty one means "clear it". The create-side
 * helpers turn "" into undefined, which on an edit would read as "unchanged"
 * and make a value impossible to remove, so edits keep the empty string.
 */
const clearable = (max: number) => text(max).optional();
const clearableUrl = z.union([httpUrlSchema, z.literal('')]).optional();
const clearableDate = z.union([z.iso.date(), z.literal('')]).optional();

export const updateDriveSchema = z.object({
  role: text(200).min(1, 'Name the role.').optional(),
  type: z.enum(OPPORTUNITY_TYPES).optional(),
  driveDate: clearableDate,
  registrationOpensAt: clearableDate,
  registrationClosesAt: clearableDate,
  locationText: clearable(160),
  compensationText: clearable(160),
  bondText: clearable(160),
  reference: clearable(80),
  noticeText: clearable(8000),
  noticeUrl: clearableUrl,
  isRegistered: z.boolean().optional(),
  attendance: z.enum(ATTENDANCE_STATUSES).optional(),
});
export type UpdateDriveInput = z.infer<typeof updateDriveSchema>;

export const driveListQuerySchema = z.object({
  scope: z.enum(['upcoming', 'all']).default('upcoming'),
});
export type DriveListQuery = z.infer<typeof driveListQuerySchema>;

export const campusEventSchema = z.object({
  type: z.enum(CAMPUS_EVENT_TYPES),
  /** Defaults to the type's name, so adding an OA is two fields: when, and go. */
  title: optional(160),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).optional(),
  location: optional(160),
  meetingUrl: optionalUrl,
  instructions: optional(2000),
  attendance: z.enum(ATTENDANCE_STATUSES).optional(),
});
export type CampusEventInput = z.infer<typeof campusEventSchema>;

export const updateCampusEventSchema = z.object({
  type: z.enum(CAMPUS_EVENT_TYPES).optional(),
  title: clearable(160),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  /** null or empty clears the end time. */
  endsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  location: clearable(160),
  meetingUrl: clearableUrl,
  instructions: clearable(2000),
  attendance: z.enum(ATTENDANCE_STATUSES).optional(),
});
export type UpdateCampusEventInput = z.infer<typeof updateCampusEventSchema>;

export const processStageSchema = z.object({
  name: text(80).min(1, 'Name the stage.'),
  kind: z.enum(CAMPUS_EVENT_TYPES),
});
export type ProcessStageInput = z.infer<typeof processStageSchema>;

/**
 * Records a stage result (FR-013). Changing a result that was already recorded
 * is a correction (FR-015): it has to be confirmed, and the earlier result stays
 * in the application's history.
 */
export const stageOutcomeSchema = z.object({
  outcome: z.enum(STAGE_OUTCOMES),
  notes: optional(1000),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  confirmCorrection: z.boolean().default(false),
});
export type StageOutcomeInput = z.infer<typeof stageOutcomeSchema>;

export const renameStageSchema = z.object({
  name: text(80).min(1, 'Name the stage.').optional(),
  notes: optional(1000),
});
export type RenameStageInput = z.infer<typeof renameStageSchema>;
