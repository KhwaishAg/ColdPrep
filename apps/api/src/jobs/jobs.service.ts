import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { createId } from '@paralleldrive/cuid2';
import {
  SYSTEM_JOB_PREFIX,
  USER_JOB_LIMITS,
  jobQuota,
  type JobPayload,
  type JobResult,
  QUEUE_NAMES,
  QUEUE_POLICIES,
  type QueueName,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { currentCorrelationId, newCorrelationId } from '../common/logging/correlation';
import { NotFoundError, RateLimitedError } from '../common/errors';

/**
 * How work leaves the request cycle.
 *
 * NFR-002 and SRS 6.6: anything slow or external is queued and the caller gets
 * a job id back immediately. Two records exist per job on purpose — the BullMQ
 * job, which is transient, and a `JobRecord` row, which is durable. The status
 * endpoint reads the row, so it can still answer after Redis has dropped the
 * job's history, and the UI can show real progress text (UI 37).
 */
@Injectable()
export class JobsService {
  private readonly queues: Record<QueueName, Queue>;

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(QUEUE_NAMES.mailSync) mailSync: Queue,
    @InjectQueue(QUEUE_NAMES.mailSend) mailSend: Queue,
    @InjectQueue(QUEUE_NAMES.reminders) reminders: Queue,
    @InjectQueue(QUEUE_NAMES.followUps) followUps: Queue,
    @InjectQueue(QUEUE_NAMES.ai) ai: Queue,
    @InjectQueue(QUEUE_NAMES.companyIngestion) companyIngestion: Queue,
    @InjectQueue(QUEUE_NAMES.analytics) analytics: Queue,
    @InjectQueue(QUEUE_NAMES.calendarSync) calendarSync: Queue,
    @InjectQueue(QUEUE_NAMES.privacy) privacy: Queue,
  ) {
    this.queues = {
      [QUEUE_NAMES.mailSync]: mailSync,
      [QUEUE_NAMES.mailSend]: mailSend,
      [QUEUE_NAMES.reminders]: reminders,
      [QUEUE_NAMES.followUps]: followUps,
      [QUEUE_NAMES.ai]: ai,
      [QUEUE_NAMES.companyIngestion]: companyIngestion,
      [QUEUE_NAMES.analytics]: analytics,
      [QUEUE_NAMES.calendarSync]: calendarSync,
      [QUEUE_NAMES.privacy]: privacy,
    };
  }

  /** SRS 8.2: one student cannot spend the expensive queues without limit. */
  private async assertWithinLimits(
    userId: string,
    queue: QueueName,
    idempotencyKey?: string,
  ): Promise<void> {
    if (!USER_JOB_LIMITS[queue] || idempotencyKey?.startsWith(SYSTEM_JOB_PREFIX)) return;
    const rows = await this.prisma.jobRecord.findMany({
      where: {
        userId,
        queue,
        createdAt: { gte: new Date(Date.now() - 24 * 3_600_000) },
        // A job with no key at all is the student's own: `NOT LIKE` on a missing value is not true.
        OR: [
          { idempotencyKey: null },
          { NOT: { idempotencyKey: { startsWith: SYSTEM_JOB_PREFIX } } },
        ],
      },
      select: { createdAt: true },
    });
    const quota = jobQuota(
      queue,
      rows.map((r) => r.createdAt),
    );
    if (!quota.allowed)
      throw new RateLimitedError(quota.message as string, quota.retryAfterSeconds);
  }

  /**
   * Queues work and returns the durable record.
   *
   * The row is written before the job is enqueued. If the enqueue then fails,
   * the record is marked FAILED rather than leaving the caller holding an id
   * that never resolves.
   */
  async enqueue<T extends object>(args: {
    queue: QueueName;
    name: string;
    userId: string;
    data: T;
    /** NFR-004. Defaults to a fresh id, which means "no deduplication wanted". */
    idempotencyKey?: string;
    /** Milliseconds from now. Used by reminders and follow-ups. */
    delayMs?: number;
    /** First message the UI shows while it waits (UI 37). */
    progressMessage?: string;
  }): Promise<JobResult> {
    const policy = QUEUE_POLICIES[args.queue];
    await this.assertWithinLimits(args.userId, args.queue, args.idempotencyKey);
    const correlationId = currentCorrelationId() ?? newCorrelationId();
    const idempotencyKey = args.idempotencyKey ?? createId();

    const record = await this.prisma.jobRecord.create({
      data: {
        userId: args.userId,
        queue: args.queue,
        status: 'QUEUED',
        progressMessage: args.progressMessage ?? null,
        correlationId,
        idempotencyKey,
      },
    });

    const payload: JobPayload<T> = {
      ...args.data,
      userId: args.userId,
      correlationId,
      idempotencyKey,
      enqueuedAt: new Date().toISOString(),
    };

    try {
      const job = await this.queues[args.queue].add(
        args.name,
        { ...payload, jobRecordId: record.id },
        {
          jobId: record.id,
          attempts: policy.attempts,
          backoff: { type: 'exponential', delay: policy.backoffDelayMs },
          delay: args.delayMs,
          removeOnComplete: { age: policy.keepCompletedSeconds, count: 1000 },
          removeOnFail: { age: 60 * 60 * 24 * 7 },
        },
      );

      const updated = await this.prisma.jobRecord.update({
        where: { id: record.id },
        data: { queueJobId: job.id ?? record.id },
      });

      return toJobResult(updated);
    } catch (error) {
      await this.prisma.jobRecord.update({
        where: { id: record.id },
        data: {
          status: 'FAILED',
          failureReason: 'Could not queue the job. The queue may be unavailable.',
          finishedAt: new Date(),
        },
      });
      throw error;
    }
  }

  /**
   * SRS 6.6: the job-status endpoint behind every long-running operation.
   * Scoped by user, like every other read (NFR-007).
   */
  async status(jobId: string, userId: string): Promise<JobResult> {
    const record = await this.prisma.jobRecord.findFirst({ where: { id: jobId, userId } });
    if (!record) throw new NotFoundError('That job');
    return toJobResult(record);
  }

  /** Jobs still in flight, for the top-bar activity indicator. */
  async active(userId: string): Promise<JobResult[]> {
    const records = await this.prisma.jobRecord.findMany({
      where: { userId, status: { in: ['QUEUED', 'RUNNING'] } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return records.map(toJobResult);
  }

  /**
   * Redis reachability, for the health endpoint.
   *
   * `getJobCounts` is the probe rather than a raw PING: it goes through the
   * same client the queues use, so it fails when the queues would fail rather
   * than when the socket happens to be open.
   */
  /** Jobs per queue and state, for the metrics page. */
  async queueCounts(): Promise<Record<string, Record<string, number>>> {
    const out: Record<string, Record<string, number>> = {};
    for (const [name, queue] of Object.entries(this.queues)) {
      out[name] = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
    }
    return out;
  }

  async queueHealth(): Promise<{ reachable: boolean; counts?: Record<string, number> }> {
    try {
      const counts = await this.queues[QUEUE_NAMES.analytics].getJobCounts();
      return { reachable: true, counts };
    } catch {
      return { reachable: false };
    }
  }
}

interface JobRecordRow {
  id: string;
  queue: string;
  status: JobResult['status'];
  progressMessage: string | null;
  progress: number;
  attemptsMade: number;
  failureReason: string | null;
  resultEntityType: string | null;
  resultEntityId: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

function toJobResult(record: JobRecordRow): JobResult {
  return {
    jobId: record.id,
    queue: record.queue,
    status: record.status,
    progressMessage: record.progressMessage,
    progress: record.progress,
    attemptsMade: record.attemptsMade,
    failureReason: record.failureReason,
    resultRef:
      record.resultEntityType && record.resultEntityId
        ? { entityType: record.resultEntityType, entityId: record.resultEntityId }
        : null,
    startedAt: record.startedAt?.toISOString() ?? null,
    finishedAt: record.finishedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  };
}
