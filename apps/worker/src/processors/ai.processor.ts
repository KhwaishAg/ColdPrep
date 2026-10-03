import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/**
 * SRS 6.4. Every LLM call runs here: versioned prompt, timeout, schema
 * validation, and an AIJob row for the audit trail (SRS 11).
 *
 * The consumer and its lifecycle are wired now; the work itself lands in step 1.2.
 */
@Processor(QUEUE_NAMES.ai, { concurrency: QUEUE_POLICIES[QUEUE_NAMES.ai].concurrency })
export class AiProcessor extends BaseProcessor {
  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.ai);
  }

  protected startMessage(): string {
    return 'Thinking it through...';
  }

  protected async handle(_job: EnvelopedJob): Promise<JobOutcome> {
    throw new NotImplementedYet('ai', '1.2');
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
