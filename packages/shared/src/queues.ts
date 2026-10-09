/**
 * The queue registry. The API produces, the worker consumes, and both read the
 * names and retry policy from here so a rename cannot silently orphan jobs.
 *
 * NFR-004: every queue retries with exponential backoff, and every job carries
 * an idempotency key so a retry cannot duplicate an external side effect.
 */

export const QUEUE_NAMES = {
  /** FR-031: periodic inbox synchronisation. */
  mailSync: 'mail-sync',
  /** FR-027: outbound sends. Strictly idempotent — a retry must never double-send. */
  mailSend: 'mail-send',
  /** FR-045: reminder delivery, scheduled with delayed jobs. */
  reminders: 'reminders',
  /** FR-028: follow-up scheduling, cancelled when a reply arrives. */
  followUps: 'follow-ups',
  /** SRS 6.4: every LLM call. */
  ai: 'ai',
  /** FR-020, FR-021: company page fetch, parse and extraction. */
  companyIngestion: 'company-ingestion',
  /** FR-070..FR-074: metric snapshot aggregation. */
  analytics: 'analytics',
  /** Calendar provider push/pull (FR-044). */
  calendarSync: 'calendar-sync',
  /** SRS 8.2: data export and account deletion. */
  privacy: 'privacy',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const ALL_QUEUE_NAMES: readonly QueueName[] = Object.values(QUEUE_NAMES);

export interface QueuePolicy {
  /** Total attempts including the first. */
  readonly attempts: number;
  /** First retry delay in ms; doubles each attempt. */
  readonly backoffDelayMs: number;
  /** Hard ceiling on one attempt, so a hung provider cannot pin a worker. */
  readonly timeoutMs: number;
  /** How many of these a single worker runs at once. */
  readonly concurrency: number;
  /**
   * How long a completed record is kept. Job history is observability, not
   * domain data — the durable record lives in Postgres.
   */
  readonly keepCompletedSeconds: number;
}

const DEFAULT_POLICY: QueuePolicy = {
  attempts: 5,
  backoffDelayMs: 2_000,
  timeoutMs: 60_000,
  concurrency: 4,
  keepCompletedSeconds: 60 * 60 * 24,
};

/**
 * Per-queue overrides. Sending mail is deliberately conservative: few attempts,
 * one at a time, because a false "sent" is worse than a late send (FR-029).
 */
export const QUEUE_POLICIES: Readonly<Record<QueueName, QueuePolicy>> = {
  [QUEUE_NAMES.mailSync]: { ...DEFAULT_POLICY, timeoutMs: 120_000, concurrency: 2 },
  [QUEUE_NAMES.mailSend]: {
    ...DEFAULT_POLICY,
    attempts: 3,
    backoffDelayMs: 5_000,
    timeoutMs: 30_000,
    concurrency: 1,
    keepCompletedSeconds: 60 * 60 * 24 * 30,
  },
  [QUEUE_NAMES.reminders]: { ...DEFAULT_POLICY, attempts: 3, concurrency: 8 },
  [QUEUE_NAMES.followUps]: { ...DEFAULT_POLICY, attempts: 3, concurrency: 2 },
  [QUEUE_NAMES.ai]: { ...DEFAULT_POLICY, attempts: 3, timeoutMs: 120_000, concurrency: 2 },
  [QUEUE_NAMES.companyIngestion]: {
    ...DEFAULT_POLICY,
    attempts: 4,
    timeoutMs: 180_000,
    concurrency: 2,
  },
  [QUEUE_NAMES.analytics]: { ...DEFAULT_POLICY, attempts: 3, timeoutMs: 300_000, concurrency: 1 },
  [QUEUE_NAMES.calendarSync]: { ...DEFAULT_POLICY, concurrency: 2 },
  // Deleting an account must not run twice at once, and an export can be large.
  [QUEUE_NAMES.privacy]: { ...DEFAULT_POLICY, attempts: 3, timeoutMs: 300_000, concurrency: 1 },
};

/**
 * Fields every job payload carries.
 *
 * `userId` is what the worker scopes its database reads to (NFR-007 applies in
 * the worker too). `correlationId` ties worker logs back to the request that
 * queued the work (NFR-013). `idempotencyKey` is the deduplication key for the
 * external side effect, not for the job row.
 */
export interface JobEnvelope {
  readonly userId: string;
  readonly correlationId: string;
  readonly idempotencyKey: string;
  readonly enqueuedAt: string;
}

export type JobPayload<T> = JobEnvelope & T;

/** Exponential backoff with full jitter, so retries from many jobs do not align. */
export function backoffDelay(attempt: number, baseMs: number, maxMs = 15 * 60 * 1000): number {
  const exponential = Math.min(baseMs * 2 ** Math.max(0, attempt - 1), maxMs);
  return Math.round(exponential * (0.5 + Math.random() * 0.5));
}

// ---- limits on what one student can ask of the expensive queues ------------------------------------------

/**
 * SRS 8.2: rate limiting on expensive AI operations. Each draft, fit check, resume reading and
 * page ingestion costs money or provider quota, and a loop in a script or a runaway client
 * would spend a whole month's allowance in minutes. The limits are per student, per queue, and
 * generous for a person: a student asking for thirty drafts in an hour is not a student.
 * Work the system starts on its own (idempotency keys beginning `system:`) is not counted
 * against the student, and a retry of a job that is already queued is not a new request.
 */
export const SYSTEM_JOB_PREFIX = 'system:';

export const USER_JOB_LIMITS: Readonly<
  Partial<Record<QueueName, { perHour: number; perDay: number; noun: string }>>
> = {
  [QUEUE_NAMES.ai]: { perHour: 30, perDay: 150, noun: 'AI requests' },
  [QUEUE_NAMES.companyIngestion]: { perHour: 20, perDay: 80, noun: 'company reads' },
  [QUEUE_NAMES.privacy]: { perHour: 3, perDay: 6, noun: 'data requests' },
};

export interface QuotaResult {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
  readonly message: string | null;
}

/**
 * Whether one more request fits, from when this student's requests were made. The student is told
 * which limit they hit, and how long until a place frees up (when the oldest request in that
 * window ages out of it).
 */
export function jobQuota(
  queue: QueueName,
  requestedAt: readonly Date[],
  now: Date = new Date(),
): QuotaResult {
  const limit = USER_JOB_LIMITS[queue];
  if (!limit) return { allowed: true, retryAfterSeconds: 0, message: null };
  const windows = [
    { ms: 3_600_000, max: limit.perHour, label: 'this hour' },
    { ms: 86_400_000, max: limit.perDay, label: 'today' },
  ];
  for (const w of windows) {
    const inside = requestedAt
      .filter((at) => now.getTime() - at.getTime() < w.ms)
      .sort((a, b) => a.getTime() - b.getTime());
    if (inside.length >= w.max) {
      const frees = (inside[inside.length - w.max] as Date).getTime() + w.ms;
      const seconds = Math.max(1, Math.ceil((frees - now.getTime()) / 1000));
      const minutes = Math.max(1, Math.ceil(seconds / 60));
      return {
        allowed: false,
        retryAfterSeconds: seconds,
        message: `You have reached the limit of ${w.max} ${limit.noun} ${w.label}. It frees up in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      };
    }
  }
  return { allowed: true, retryAfterSeconds: 0, message: null };
}
