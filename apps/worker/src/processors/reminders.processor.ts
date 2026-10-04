import { InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { deliverDueReminders } from '@coldprep/integrations';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/** How often due reminders are looked for. Reminders are minutes-grained, so this is generous. */
const SWEEP_EVERY_MS = 30_000;

/**
 * FR-045. Registers the scheduled job that delivers reminders.
 *
 * A repeatable job rather than one delayed job per reminder: a reminder is a row
 * with an absolute time, so when an event moves the row simply changes, with no
 * stale delayed job left in Redis to cancel. If Redis loses its state, the next
 * sweep still finds everything that is due, because the database is the record.
 */
@Injectable()
export class ReminderScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUE_NAMES.reminders) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'reminder-sweep',
      { every: SWEEP_EVERY_MS },
      {
        name: 'sweep',
        data: {},
        opts: { removeOnComplete: true, removeOnFail: 50, attempts: 1 },
      },
    );
  }
}

/**
 * Delivers every reminder that has come due as an in-app notification. The
 * delivery itself is idempotent (see `deliverDueReminders`), so overlapping
 * sweeps or a retry cannot notify twice.
 */
@Processor(QUEUE_NAMES.reminders, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.reminders].concurrency,
})
export class RemindersProcessor extends BaseProcessor {
  constructor(private readonly records: JobRecordService) {
    super(records, QUEUE_NAMES.reminders);
  }

  protected startMessage(): string {
    return 'Delivering your reminders...';
  }

  /**
   * The sweep is a scheduled job, not student-initiated work, so it has no job
   * record to update; it bypasses the base class's record keeping.
   */
  override async process(job: Job): Promise<JobOutcome> {
    const { delivered, skipped } = await deliverDueReminders(this.records.client);
    if (delivered > 0 || skipped > 0) {
      console.warn(
        JSON.stringify({
          level: 'info',
          queue: QUEUE_NAMES.reminders,
          msg: `reminder sweep: ${delivered} delivered, ${skipped} skipped`,
          jobId: job.id,
          time: new Date().toISOString(),
        }),
      );
    }
    return {};
  }

  protected handle(_job: EnvelopedJob): Promise<JobOutcome> {
    return Promise.resolve({});
  }
}
