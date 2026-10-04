import { z } from 'zod';
import { CALENDAR_EVENT_CATEGORIES } from '../enums';
import { MAX_REMINDER_OFFSET_MINUTES, MAX_REMINDERS_PER_EVENT } from '../reminders';
import { httpUrlSchema, idSchema } from './common';

/**
 * Calendar events, reminders and the preferences around them (FR-044, FR-045).
 * One schema validates the form and the API request.
 */

const text = (max: number) => z.string().trim().max(max);

const offsetsSchema = z
  .array(z.number().int().min(1).max(MAX_REMINDER_OFFSET_MINUTES))
  .max(MAX_REMINDERS_PER_EVENT);

/** Create. Reminders are optional: leaving them out applies the student's defaults. */
export const calendarEventSchema = z.object({
  title: text(160).min(1, 'Give the event a title.'),
  category: z.enum(CALENDAR_EVENT_CATEGORIES),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).optional(),
  isAllDay: z.boolean().optional(),
  location: text(160)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  meetingUrl: z
    .union([httpUrlSchema, z.literal('')])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  description: text(2000)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  applicationId: idSchema.optional(),
  /** Minutes before the start. Omitted means "use my defaults"; `[]` means none. */
  reminderOffsets: offsetsSchema.optional(),
});
export type CalendarEventInput = z.infer<typeof calendarEventSchema>;

/**
 * Edit. Every field optional, and an empty string clears a text field (the
 * create-side helpers turn "" into "not provided", which on an edit would make a
 * value impossible to remove).
 */
export const updateCalendarEventSchema = z.object({
  title: text(160).min(1, 'Give the event a title.').optional(),
  category: z.enum(CALENDAR_EVENT_CATEGORIES).optional(),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  endsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  isAllDay: z.boolean().optional(),
  location: text(160).optional(),
  meetingUrl: z.union([httpUrlSchema, z.literal('')]).optional(),
  description: text(2000).optional(),
  reminderOffsets: offsetsSchema.optional(),
});
export type UpdateCalendarEventInput = z.infer<typeof updateCalendarEventSchema>;

/** A window of the calendar, for the Month, Week and Agenda views. */
export const calendarRangeQuerySchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine((v) => new Date(v.to).getTime() > new Date(v.from).getTime(), {
    path: ['to'],
    message: 'The end of the range has to come after the start.',
  })
  .refine((v) => new Date(v.to).getTime() - new Date(v.from).getTime() <= 100 * 24 * 3600 * 1000, {
    path: ['to'],
    message: 'Ask for at most about three months at a time.',
  });
export type CalendarRangeQuery = z.infer<typeof calendarRangeQuerySchema>;

/**
 * Pushes events to the connected calendar. Either one event, or every upcoming
 * event of an application, which is what "Add to calendar" on a drive or an
 * application page means.
 */
export const syncRequestSchema = z
  .object({
    eventId: idSchema.optional(),
    applicationId: idSchema.optional(),
  })
  .refine((v) => Boolean(v.eventId) !== Boolean(v.applicationId), {
    message: 'Say which event, or which application.',
  });
export type SyncRequest = z.infer<typeof syncRequestSchema>;

/** Settings → Calendar and Notifications. */
export const calendarPreferencesSchema = z.object({
  /** Which connected account new pushes go to. */
  calendarAccountId: idSchema.nullable().optional(),
  /** Mirror every new event automatically, instead of per event. */
  calendarAutoSync: z.boolean().optional(),
  /** Reminders a new event gets by default. */
  defaultReminderOffsets: offsetsSchema.optional(),
  remindersEnabled: z.boolean().optional(),
});
export type CalendarPreferencesInput = z.infer<typeof calendarPreferencesSchema>;

export const markNotificationsReadSchema = z.object({
  ids: z.array(idSchema).max(100).optional(),
  all: z.boolean().optional(),
});
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;
