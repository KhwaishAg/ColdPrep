import { Processor } from '@nestjs/bullmq';
import { UnrecoverableError } from 'bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';
import { WorkerIntegrations } from '../integrations.service';

type CalendarSyncData =
  | { op: 'upsert'; calendarEventId: string }
  | { op: 'delete'; connectedAccountId: string; providerEventId: string };

/** A failure that retrying cannot fix, carrying the sentence the student will read. */
class SyncFailed extends UnrecoverableError {
  constructor(readonly userMessage: string) {
    super(userMessage);
  }
}

/**
 * FR-044. Pushes local events to Google or Microsoft. ColdPrep stays the system
 * of record, so a provider failure leaves local state untouched (SRS 6.3, 7): the
 * event keeps existing and records that its sync failed.
 *
 * Temporary trouble (a rate limit, an outage) is retried with exponential
 * backoff by BullMQ; a revoked permission or a rejected event is not, because
 * trying again changes nothing (NFR-004).
 */
@Processor(QUEUE_NAMES.calendarSync, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.calendarSync].concurrency,
})
export class CalendarSyncProcessor extends BaseProcessor<CalendarSyncData> {
  constructor(
    jobRecords: JobRecordService,
    private readonly integrations: WorkerIntegrations,
  ) {
    super(jobRecords, QUEUE_NAMES.calendarSync);
  }

  protected startMessage(): string {
    return 'Updating your calendar...';
  }

  protected async handle(job: EnvelopedJob<CalendarSyncData>): Promise<JobOutcome> {
    const { userId } = job.data;
    const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const runner = this.integrations.calendarSync;

    const outcome =
      job.data.op === 'upsert'
        ? await runner.upsert(userId, job.data.calendarEventId, isLastAttempt)
        : await runner.remove(
            userId,
            {
              connectedAccountId: job.data.connectedAccountId,
              providerEventId: job.data.providerEventId,
            },
            isLastAttempt,
          );

    switch (outcome.outcome) {
      case 'SYNCED':
        return job.data.op === 'upsert'
          ? { result: { entityType: 'CalendarEvent', entityId: job.data.calendarEventId } }
          : {};
      case 'SKIPPED':
        return {};
      case 'RETRY':
        // Thrown so BullMQ backs off and tries again; the event stays "adding".
        throw outcome.error;
      case 'FAILED':
        throw new SyncFailed(outcome.message);
    }
  }
}
