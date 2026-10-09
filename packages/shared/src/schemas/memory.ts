import { z } from 'zod';
import {
  ASSESSMENT_TYPES,
  CONFIDENCE_RATINGS,
  STAGE_OUTCOMES,
  WEAKNESS_SEVERITIES,
} from '../enums';
import { idSchema, isoDateTimeSchema } from './common';

/** Placement Memory requests (FR-062, FR-063). Everything is checked here, before it is stored. */

const text = (max: number) => z.string().trim().max(max);
const required = (max: number, message: string) => text(max).min(1, message);
const optionalText = (max: number) =>
  text(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const questionSchema = z.object({
  text: required(1000, 'Write the question.'),
  answerNotes: optionalText(2000),
  difficulty: optionalText(40),
  wasSolved: z.boolean().optional(),
  topicId: idSchema.optional(),
});
export type QuestionInput = z.infer<typeof questionSchema>;

export const updateQuestionSchema = z.object({
  text: required(1000, 'Write the question.').optional(),
  answerNotes: text(2000).nullable().optional(),
  difficulty: text(40).nullable().optional(),
  wasSolved: z.boolean().nullable().optional(),
  topicId: idSchema.nullable().optional(),
});
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;

export const lessonSchema = z.object({ text: required(1000, 'Write the lesson.') });
export type LessonInput = z.infer<typeof lessonSchema>;
export const updateLessonSchema = lessonSchema;
export type UpdateLessonInput = LessonInput;

export const weaknessSchema = z.object({
  label: required(160, 'Say what you struggled with.'),
  severity: z.enum(WEAKNESS_SEVERITIES).default('MODERATE'),
  topicId: idSchema.optional(),
  /** The round it came from. Left out, it is a weakness written down directly. */
  assessmentId: idSchema.optional(),
});
export type WeaknessInput = z.infer<typeof weaknessSchema>;

export const updateWeaknessSchema = z.object({
  label: required(160, 'Say what you struggled with.').optional(),
  severity: z.enum(WEAKNESS_SEVERITIES).optional(),
  topicId: idSchema.nullable().optional(),
  resolved: z.boolean().optional(),
});
export type UpdateWeaknessInput = z.infer<typeof updateWeaknessSchema>;

/** A round (an assessment or an interview), with what was asked and learned if known. */
export const createRoundSchema = z.object({
  applicationId: idSchema,
  type: z.enum(ASSESSMENT_TYPES),
  occurredAt: isoDateTimeSchema,
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  confidence: z.enum(CONFIDENCE_RATINGS).optional(),
  outcome: z.enum(STAGE_OUTCOMES).default('PENDING'),
  platform: optionalText(80),
  notes: optionalText(4000),
  mistakes: optionalText(2000),
  /** The calendar event this was recorded for, which stops it being offered again. */
  calendarEventId: idSchema.optional(),
  questions: z.array(questionSchema).max(40).optional(),
  lessons: z.array(lessonSchema).max(20).optional(),
  weaknesses: z
    .array(weaknessSchema.omit({ assessmentId: true }))
    .max(20)
    .optional(),
});
export type CreateRoundInput = z.infer<typeof createRoundSchema>;

export const updateRoundSchema = z.object({
  type: z.enum(ASSESSMENT_TYPES).optional(),
  occurredAt: isoDateTimeSchema.optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  confidence: z.enum(CONFIDENCE_RATINGS).nullable().optional(),
  outcome: z.enum(STAGE_OUTCOMES).optional(),
  platform: text(80).nullable().optional(),
  notes: text(4000).nullable().optional(),
  mistakes: text(2000).nullable().optional(),
});
export type UpdateRoundInput = z.infer<typeof updateRoundSchema>;

export const roundsForSchema = z.object({ applicationId: idSchema });
export type RoundsForQuery = z.infer<typeof roundsForSchema>;
