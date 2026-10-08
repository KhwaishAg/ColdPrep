import { InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { UnrecoverableError, type Job, type Queue } from 'bullmq';
import { createLlm, type LlmPort } from '@coldprep/ai';
import { ReplyClassifierRunner } from '@coldprep/ingestion';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';
import { WorkerIntegrations } from '../integrations.service';
import { workerEnv } from '../config';

/** How often every connected inbox is looked at. Replies are not urgent to the minute. */
const SWEEP_EVERY_MS = 10 * 60_000;

/**
 * FR-031. Registers the scheduled look at connected inboxes: one repeatable job, so a
 * lost Redis state only delays the next look and the database stays the record.
 */
@Injectable()
export class MailSyncScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUE_NAMES.mailSync) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'mail-sync-sweep',
      { every: SWEEP_EVERY_MS },
      { name: 'sweep', data: {}, opts: { removeOnComplete: true, removeOnFail: 50, attempts: 1 } },
    );
  }
}

interface MailSyncData {
  accountId?: string;
}

/** A sync that cannot be retried into working, carrying the sentence the student will read. */
class SyncFailed extends UnrecoverableError {
  constructor(readonly userMessage: string) {
    super(userMessage);
  }
}

/**
 * FR-031, FR-032, FR-033, FR-036. Reads replies for the student, stores them, and suggests
 * what each one is.
 *
 * Reading is idempotent (a message is stored once, whatever happens to the job), so a
 * retry after a failure can never duplicate an event. A transient failure is retried with
 * backoff; one that retrying cannot fix, such as a revoked permission, ends the job with a
 * sentence and waits for the student to reconnect.
 */
@Processor(QUEUE_NAMES.mailSync, { concurrency: QUEUE_POLICIES[QUEUE_NAMES.mailSync].concurrency })
export class MailSyncProcessor extends BaseProcessor<MailSyncData> {
  private readonly llm: LlmPort | null;

  constructor(
    jobRecords: JobRecordService,
    private readonly integrations: WorkerIntegrations,
  ) {
    super(jobRecords, QUEUE_NAMES.mailSync);
    const env = workerEnv();
    this.llm = createLlm({
      provider: env.LLM_PROVIDER,
      apiKey: env.LLM_API_KEY,
      model: env.LLM_MODEL,
      baseUrl: env.LLM_BASE_URL,
    });
  }

  protected startMessage(): string {
    return 'Checking your inbox...';
  }

  /**
   * The scheduled look is not student-initiated work, so it has no job record: it
   * bypasses the base class's record keeping and looks at every connected inbox.
   */
  override async process(job: Job): Promise<JobOutcome> {
    if (job.name !== 'sweep') return super.process(job as EnvelopedJob<MailSyncData>);

    const accounts = await this.jobRecords.client.connectedAccount.findMany({
      where: { status: 'CONNECTED', capabilities: { has: 'MAIL_READ' } },
      select: { id: true, userId: true },
    });
    let stored = 0;
    for (const account of accounts) {
      try {
        const outcome = await this.run(account.userId, account.id, true, null);
        stored += outcome.stored;
      } catch (error) {
        // One inbox failing never stops the others; the failure is on the account already.
        console.warn(
          JSON.stringify({
            level: 'warn',
            queue: QUEUE_NAMES.mailSync,
            msg: `sweep: ${error instanceof Error ? error.message : 'a sync failed'}`,
            time: new Date().toISOString(),
          }),
        );
      }
    }
    if (accounts.length > 0) {
      console.warn(
        JSON.stringify({
          level: 'info',
          queue: QUEUE_NAMES.mailSync,
          msg: `inbox sweep: ${accounts.length} inbox(es), ${stored} new message(s)`,
          jobId: job.id,
          time: new Date().toISOString(),
        }),
      );
    }
    return {};
  }

  protected async handle(job: EnvelopedJob<MailSyncData>): Promise<JobOutcome> {
    const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const outcome = await this.run(
      job.data.userId,
      job.data.accountId,
      isLastAttempt,
      job.id ?? null,
    );
    await this.progress(job, 90, 'Reading what came in...');
    return {
      message:
        outcome.stored === 0
          ? 'Nothing new in your inbox.'
          : outcome.replies === 0
            ? `Saved ${outcome.stored} new message${outcome.stored === 1 ? '' : 's'}.`
            : `Found ${outcome.replies} new repl${outcome.replies === 1 ? 'y' : 'ies'}.`,
    };
  }

  /** One inbox: read what is new, then suggest what each new reply is. */
  private async run(
    userId: string,
    accountId: string | undefined,
    isLastAttempt: boolean,
    queueJobId: string | null,
  ): Promise<{ stored: number; replies: number }> {
    const synced = await this.integrations.mailSync.sync({ userId, accountId, isLastAttempt });
    switch (synced.outcome) {
      case 'SKIPPED':
        throw new SyncFailed(synced.reason);
      case 'FAILED':
        throw new SyncFailed(synced.message);
      case 'RETRY':
        // Thrown so BullMQ backs off and tries again; what was stored stays stored.
        throw synced.error;
      case 'DONE':
        break;
    }
    // Replies that were stored on an earlier look but never read (the job died between the
    // two) are picked up here too, since only replies with no suggestion are classified.
    await new ReplyClassifierRunner({
      db: this.jobRecords.client,
      llm: this.llm,
      modelName: workerEnv().LLM_MODEL,
    }).classify({ userId, queueJobId });
    return { stored: synced.result.stored, replies: synced.result.replies };
  }
}
