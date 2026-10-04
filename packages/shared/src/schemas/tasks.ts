import { z } from 'zod';
import { TASK_CATEGORIES, TASK_PRIORITIES } from '../enums';
import { idSchema } from './common';

/**
 * Tasks, board columns, labels and study sessions (FR-050 to FR-054). One schema
 * validates the form and the API request.
 */

const text = (max: number) => z.string().trim().max(max);

/** Create. A due date is the end of that day in the student's time zone, sent as an instant. */
export const taskSchema = z.object({
  title: text(200).min(1, 'What needs doing?'),
  description: text(4000)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  category: z.enum(TASK_CATEGORIES).default('OTHER'),
  priority: z.enum(TASK_PRIORITIES).default('SHOULD_DO'),
  estimateMinutes: z.coerce.number().int().min(5).max(600).optional(),
  dueAt: z.iso.datetime({ offset: true }).optional(),
  /** Which board column it starts in. Omitted: Today if it is due today, else the first column. */
  columnId: idSchema.optional(),
  labelIds: z.array(idSchema).max(8).default([]),
  applicationId: idSchema.optional(),
  companyId: idSchema.optional(),
  topicId: idSchema.optional(),
});
export type TaskInput = z.infer<typeof taskSchema>;

/** Edit. Every field optional; `null` or an empty string clears a clearable field. */
export const updateTaskSchema = z.object({
  title: text(200).min(1, 'What needs doing?').optional(),
  description: text(4000).optional(),
  category: z.enum(TASK_CATEGORIES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  estimateMinutes: z.coerce.number().int().min(5).max(600).nullable().optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  labelIds: z.array(idSchema).max(8).optional(),
  applicationId: idSchema.nullable().optional(),
  companyId: idSchema.nullable().optional(),
  topicId: idSchema.nullable().optional(),
});
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

/**
 * Drops a card into a column (FR-053). The neighbours name where, so the server
 * works out the order itself and a stale client cannot write a position that
 * collides with a card it has not seen.
 */
export const moveTaskSchema = z.object({
  columnId: idSchema,
  /** The card that will sit immediately above it in the destination column. */
  beforeId: idSchema.optional(),
  /** The card that will sit immediately below it. */
  afterId: idSchema.optional(),
});
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;

export const completeTaskSchema = z.object({ done: z.boolean() });
export type CompleteTaskInput = z.infer<typeof completeTaskSchema>;

export const columnSchema = z.object({
  name: text(40).min(1, 'Name the column.'),
  wipLimit: z.coerce.number().int().min(1).max(50).optional(),
});
export type ColumnInput = z.infer<typeof columnSchema>;

export const updateColumnSchema = z.object({
  name: text(40).min(1, 'Name the column.').optional(),
  wipLimit: z.coerce.number().int().min(1).max(50).nullable().optional(),
  /** Cards dropped here count as finished. Only one column is the Done column. */
  isDoneColumn: z.boolean().optional(),
  /** Cards here appear on the Today page. Only one column is the Today column. */
  isTodayColumn: z.boolean().optional(),
});
export type UpdateColumnInput = z.infer<typeof updateColumnSchema>;

export const reorderColumnsSchema = z.object({ ids: z.array(idSchema).min(1).max(20) });
export type ReorderColumnsInput = z.infer<typeof reorderColumnsSchema>;

export const labelSchema = z.object({
  name: text(30).min(1, 'Name the label.'),
  tone: z.string().trim().max(20).default('neutral'),
});
export type LabelInput = z.infer<typeof labelSchema>;

/** FR-054: time spent studying, for analytics. */
export const studySessionSchema = z.object({
  minutes: z.coerce.number().int().min(1).max(600),
  topicId: idSchema.optional(),
  taskId: idSchema.optional(),
  notes: text(500)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  /** When it happened; defaults to now minus its length. */
  startedAt: z.iso.datetime({ offset: true }).optional(),
});
export type StudySessionInput = z.infer<typeof studySessionSchema>;

export const todayQuerySchema = z.object({ tz: z.string().trim().max(64).optional() });
export type TodayQuery = z.infer<typeof todayQuerySchema>;
