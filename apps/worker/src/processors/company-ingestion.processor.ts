import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/**
 * FR-020, FR-021, FR-022. Fetches permitted pages, extracts requirements and
 * stores provenance. Fetched text is untrusted input (SRS 8).
 *
 * The consumer and its lifecycle are wired now; the work itself lands in step 3.1.
 */
@Processor(QUEUE_NAMES.companyIngestion, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.companyIngestion].concurrency,
})
export class CompanyIngestionProcessor extends BaseProcessor {
  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.companyIngestion);
  }

  protected startMessage(): string {
    return 'Reading the company page...';
  }

  protected async handle(_job: EnvelopedJob): Promise<JobOutcome> {
    throw new NotImplementedYet('companyIngestion', '3.1');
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
