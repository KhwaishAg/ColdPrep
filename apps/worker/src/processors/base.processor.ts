import { WorkerHost } from '@nestjs/bullmq';
import { UnrecoverableError, type Job } from 'bullmq';
import type { JobEnvelope } from '@coldprep/shared';
import { JobRecordService } from '../job-record.service';
import { jobFinished } from '../metrics';

export type EnvelopedJob<T = unknown> = Job<JobEnvelope & T & { jobRecordId: string }>;

/**
 * Shared behaviour for every consumer.
 *
 * Each processor gets the same lifecycle without repeating it: mark running,
 * run, mark succeeded or failed, and log with the correlation id the API minted
 * when the job was queued (NFR-013). `willRetry` is computed from the attempt
 * count, so an intermediate failure does not surface to the student as a broken
 * job (NFR-004).
 */
export abstract class BaseProcessor<T = unknown> extends WorkerHost {
  protected constructor(
    protected readonly jobRecords: JobRecordService,
    private readonly label: string,
  ) {
    super();
  }

  /** The actual work. Throw to fail the attempt and let BullMQ back off. */
  protected abstract handle(job: EnvelopedJob<T>): Promise<JobOutcome>;

  /** First line the UI shows while this job waits (UI 37). */
  protected abstract startMessage(job: EnvelopedJob<T>): string;

  async process(job: EnvelopedJob<T>): Promise<JobOutcome> {
    const { jobRecordId, correlationId } = job.data;

    await this.jobRecords.markRunning(jobRecordId, this.startMessage(job));
    const began = Date.now();

    try {
      const outcome = await this.handle(job);
      await this.jobRecords.markSucceeded(jobRecordId, outcome.result, outcome.message);
      jobFinished(this.label, 'succeeded', (Date.now() - began) / 1000);
      this.log('info', correlationId, `${this.label} finished`);
      return outcome;
    } catch (error) {
      const attemptsMade = job.attemptsMade + 1;
      const maxAttempts = job.opts.attempts ?? 1;
      // An error that says retrying cannot help (a page that refuses, an AI answer
      // that is unusable) ends the job now instead of waiting out the backoff.
      const final =
        error instanceof Error && (error as { retryable?: boolean }).retryable === false;
      const willRetry = !final && attemptsMade < maxAttempts;
      jobFinished(this.label, willRetry ? 'retry' : 'failed', (Date.now() - began) / 1000);

      await this.jobRecords.markFailed(
        jobRecordId,
        userFacingReason(error),
        attemptsMade,
        willRetry,
      );

      this.log(
        willRetry ? 'warn' : 'error',
        correlationId,
        `${this.label} attempt ${attemptsMade}/${maxAttempts} failed: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );

      throw final ? new UnrecoverableError(userFacingReason(error)) : error;
    }
  }

  protected async progress(job: EnvelopedJob<T>, percent: number, message: string): Promise<void> {
    await this.jobRecords.progress(job.data.jobRecordId, percent, message);
    await job.updateProgress(percent);
  }

  protected log(level: 'info' | 'warn' | 'error', correlationId: string, message: string): void {
    const line = JSON.stringify({
      level,
      correlationId,
      queue: this.label,
      msg: message,
      time: new Date().toISOString(),
    });
    if (level === 'error') console.error(line);
    else console.warn(line);
  }
}

export interface JobOutcome {
  /** Where the UI should go once the job finishes, if anywhere. */
  readonly result?: { entityType: string; entityId: string };
  /** What happened, in a sentence, shown once the job finishes. */
  readonly message?: string;
}

/**
 * A sentence for the student (UI 40). Provider messages and stack traces stay
 * in the logs; they are not wording anyone wrote for a screen (NFR-013).
 */
function userFacingReason(error: unknown): string {
  if (error instanceof Error && 'userMessage' in error) {
    return String((error as Error & { userMessage: string }).userMessage);
  }
  return 'That did not finish. We will try again shortly.';
}
