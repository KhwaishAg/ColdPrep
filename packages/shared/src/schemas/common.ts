import { z } from 'zod';
import { JOB_STATUSES } from '../enums';

/** cuid2, which is what Prisma generates for every id in the schema. */
export const idSchema = z.string().min(20).max(40);

export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/** Date without a time component, used for drive dates and target dates. */
export const isoDateSchema = z.iso.date();

export const emailSchema = z.string().trim().toLowerCase().email().max(320);

/**
 * Company domains are the duplicate-prevention key (step 1.3), so they are
 * normalised on the way in: lower-cased, no scheme, no www, no trailing slash.
 */
export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) =>
    value
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, ''),
  )
  .pipe(
    z
      .string()
      .min(3)
      .max(253)
      .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, {
        message: 'That does not look like a domain. Try something like stripe.com.',
      }),
  );

/** Only http(s). Anything the ingestion layer fetches has to pass this first (3.1). */
export const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), {
    message: 'Only http and https links are supported.',
  });

export const paginationQuerySchema = z.object({
  /** Opaque cursor; the API treats it as a record id. */
  cursor: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const sortDirectionSchema = z.enum(['asc', 'desc']).default('desc');

export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: idSchema.nullable(),
    total: z.number().int().nonnegative().optional(),
  });
}

/**
 * The error body every failed request returns. One shape means the web app has
 * one error renderer, and the correlation id gives the user something to quote
 * when something goes wrong (NFR-013).
 */
export const apiErrorSchema = z.object({
  statusCode: z.number().int(),
  /** Stable machine-readable code, e.g. VALIDATION_FAILED. */
  code: z.string(),
  /** Shown to the user. Human, specific, no stack traces (UI 40). */
  message: z.string(),
  correlationId: z.string(),
  /** Field-level problems, keyed by dotted path. */
  details: z.record(z.string(), z.array(z.string())).optional(),
  timestamp: isoDateTimeSchema,
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const jobStatusSchema = z.enum(JOB_STATUSES);

/**
 * SRS 6.6 and NFR-002: anything slow returns a job reference immediately
 * instead of holding the request open.
 */
export const jobReferenceSchema = z.object({
  jobId: z.string(),
  queue: z.string(),
  status: jobStatusSchema,
  /** UI 37 wants real progress text, not "Loading...". */
  progressMessage: z.string().nullable(),
  progress: z.number().min(0).max(100).nullable(),
  createdAt: isoDateTimeSchema,
});
export type JobReference = z.infer<typeof jobReferenceSchema>;

export const jobResultSchema = jobReferenceSchema.extend({
  startedAt: isoDateTimeSchema.nullable(),
  finishedAt: isoDateTimeSchema.nullable(),
  attemptsMade: z.number().int().nonnegative(),
  /** Present only on FAILED. Never carries provider payloads or secrets. */
  failureReason: z.string().nullable(),
  resultRef: z
    .object({ entityType: z.string(), entityId: idSchema })
    .nullable()
    .describe('What the job produced, so the UI can navigate to it.'),
});
export type JobResult = z.infer<typeof jobResultSchema>;

export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  checks: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['ok', 'down']),
      latencyMs: z.number().nonnegative().nullable(),
      detail: z.string().optional(),
    }),
  ),
});
export type Health = z.infer<typeof healthSchema>;
