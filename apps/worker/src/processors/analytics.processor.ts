import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/**
 * FR-070 to FR-074. Aggregates MetricSnapshot rows so the dashboard read stays
 * inside NFR-001, and collects expired idempotency records.
 *
 * The consumer and its lifecycle are wired now; the work itself lands in step 2.4.
 */
@Processor(QUEUE_NAMES.analytics, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.analytics].concurrency,
})
export class AnalyticsProcessor extends BaseProcessor {
  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.analytics);
  }

  protected startMessage(): string {
    return 'Recalculating your numbers...';
  }

  protected async handle(_job: EnvelopedJob): Promise<JobOutcome> {
    throw new NotImplementedYet('analytics', '2.4');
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
