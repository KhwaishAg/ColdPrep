import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/**
 * FR-044. Pushes local events to Google or Microsoft. ColdPrep stays the system
 * of record, so a provider failure leaves local state untouched (SRS 6.3, 7).
 *
 * The consumer and its lifecycle are wired now; the work itself lands in step 2.2.
 */
@Processor(QUEUE_NAMES.calendarSync, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.calendarSync].concurrency,
})
export class CalendarSyncProcessor extends BaseProcessor {
  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.calendarSync);
  }

  protected startMessage(): string {
    return 'Updating your calendar...';
  }

  protected async handle(_job: EnvelopedJob): Promise<JobOutcome> {
    throw new NotImplementedYet('calendarSync', '2.2');
  }
}

/**
 * Thrown by a consumer whose step has not been built yet. Carries a
 * `userMessage` so the job record shows something honest rather than a stack
 * trace, and is non-retryable in spirit — retrying will not implement it.
 */
class NotImplementedYet extends Error {
  readonly userMessage: string;

  constructor(queue: string, step: string) {
    super(`The ${queue} queue is wired but its work arrives in step ${step}.`);
    this.name = 'NotImplementedYet';
    this.userMessage = 'That part of ColdPrep is not built yet.';
  }
}
