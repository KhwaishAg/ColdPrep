import { z } from 'zod';
import { MAX_FOLLOW_UP_DELAY_DAYS, MIN_FOLLOW_UP_DELAY_DAYS } from '../follow-ups';
import { emailSchema, idSchema } from './common';

/** Settings → Follow-ups: whether they are scheduled at all, and how long after a send. */
export const followUpSettingsSchema = z.object({
  enabled: z.boolean(),
  delayDays: z
    .number()
    .int('Use whole days.')
    .min(MIN_FOLLOW_UP_DELAY_DAYS, `At least ${MIN_FOLLOW_UP_DELAY_DAYS} day.`)
    .max(MAX_FOLLOW_UP_DELAY_DAYS, `At most ${MAX_FOLLOW_UP_DELAY_DAYS} days.`),
});
export type FollowUpSettingsInput = z.infer<typeof followUpSettingsSchema>;

/** A new date for one follow-up. */
export const rescheduleFollowUpSchema = z.object({
  scheduledAt: z.iso.datetime({ offset: true }),
});
export type RescheduleFollowUpInput = z.infer<typeof rescheduleFollowUpSchema>;

/** Stop contacting someone: by contact, or by an address on its own. */
export const stopContactSchema = z
  .object({
    contactId: idSchema.optional(),
    email: emailSchema.optional(),
    reason: z
      .string()
      .trim()
      .max(300)
      .optional()
      .transform((v) => v || undefined),
  })
  .refine((v) => v.contactId || v.email, { message: 'Say who to stop contacting.' });
export type StopContactInput = z.infer<typeof stopContactSchema>;
