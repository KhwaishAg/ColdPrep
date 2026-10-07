import { Processor } from '@nestjs/bullmq';
import { UnrecoverableError } from 'bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';
import { WorkerIntegrations } from '../integrations.service';

interface MailSendData {
  outreachId: string;
  idempotencyKey: string;
}

/** A send that did not go, carrying the sentence the student will read. Retrying cannot help. */
class SendFailed extends UnrecoverableError {
  constructor(readonly userMessage: string) {
    super(userMessage);
  }
}

/**
 * FR-027, FR-029. Sends one email the student confirmed, and records what happened.
 *
 * The rule the whole step turns on: a failure is never written as a send, and an unclear
 * failure is never retried. The runner only sends what was accepted under this job's
 * idempotency key, so a duplicate job, or a retry after a success, finds nothing to do.
 * Only a provider rate limit, which means nothing was sent, is retried with backoff.
 */
@Processor(QUEUE_NAMES.mailSend, { concurrency: QUEUE_POLICIES[QUEUE_NAMES.mailSend].concurrency })
export class MailSendProcessor extends BaseProcessor<MailSendData> {
  constructor(
    jobRecords: JobRecordService,
    private readonly integrations: WorkerIntegrations,
  ) {
    super(jobRecords, QUEUE_NAMES.mailSend);
  }

  protected startMessage(): string {
    return 'Sending your email...';
  }

  protected async handle(job: EnvelopedJob<MailSendData>): Promise<JobOutcome> {
    const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const outcome = await this.integrations.mailSend.send({
      userId: job.data.userId,
      outreachId: job.data.outreachId,
      idempotencyKey: job.data.idempotencyKey,
      isLastAttempt,
    });

    switch (outcome.outcome) {
      case 'SENT':
        return {
          result: { entityType: 'Outreach', entityId: job.data.outreachId },
          message: 'Your email was sent.',
        };
      case 'SKIPPED':
        return { result: { entityType: 'Outreach', entityId: job.data.outreachId } };
      case 'RETRY':
        // Thrown so BullMQ backs off and tries again; the email stays "sending".
        throw outcome.error;
      case 'FAILED':
        throw new SendFailed(outcome.message);
    }
  }
}
