import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/**
 * FR-031, FR-032, FR-036. Pulls only the threads ColdPrep started (NFR-008),
 * matches replies to outreach, and records a sync failure without creating
 * duplicate events on retry.
 *
 * The consumer and its lifecycle are wired now; the work itself lands in step 4.2.
 */
@Processor(QUEUE_NAMES.mailSync, { concurrency: QUEUE_POLICIES[QUEUE_NAMES.mailSync].concurrency })
export class MailSyncProcessor extends BaseProcessor {
  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.mailSync);
  }

  protected startMessage(): string {
    return 'Checking your inbox...';
  }

  protected async handle(_job: EnvelopedJob): Promise<JobOutcome> {
    throw new NotImplementedYet('mailSync', '4.2');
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
