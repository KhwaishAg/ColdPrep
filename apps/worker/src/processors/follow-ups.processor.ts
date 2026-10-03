import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/**
 * FR-028. Cancelled when a reply arrives and capped per contact, which is what
 * stops the runaway follow-ups in SRS 8.1.
 *
 * The consumer and its lifecycle are wired now; the work itself lands in step 4.3.
 */
@Processor(QUEUE_NAMES.followUps, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.followUps].concurrency,
})
export class FollowUpsProcessor extends BaseProcessor {
  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.followUps);
  }

  protected startMessage(): string {
    return 'Preparing your follow-up...';
  }

  protected async handle(_job: EnvelopedJob): Promise<JobOutcome> {
    throw new NotImplementedYet('followUps', '4.3');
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
