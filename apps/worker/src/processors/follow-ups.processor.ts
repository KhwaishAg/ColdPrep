import { InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { prepareDueFollowUps } from '@coldprep/db';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

/** How often follow-ups that have come due are looked for. A follow-up is a day-grained thing. */
const SWEEP_EVERY_MS = 10 * 60_000;

/**
 * FR-028. Registers the scheduled look at follow-ups: one repeatable job. A follow-up is a
 * row with an absolute time, so if Redis loses its state the next sweep still finds everything
 * that is due, because the database is the record.
 */
@Injectable()
export class FollowUpScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUE_NAMES.followUps) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'follow-up-sweep',
      { every: SWEEP_EVERY_MS },
      { name: 'sweep', data: {}, opts: { removeOnComplete: true, removeOnFail: 50, attempts: 1 } },
    );
  }
}

/**
 * FR-028, SRS 8.1. For every follow-up that has come due, either stops it (they replied, the
 * contact was stopped, the cap is reached, the application is over) or writes the draft for
 * the student to review, and tells them it is ready. **It never sends anything**: a follow-up
 * is an email like any other and goes only when the student confirms it.
 *
 * The work is idempotent, so overlapping sweeps or a retry cannot write two drafts.
 */
@Processor(QUEUE_NAMES.followUps, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.followUps].concurrency,
})
export class FollowUpsProcessor extends BaseProcessor {
  constructor(private readonly records: JobRecordService) {
    super(records, QUEUE_NAMES.followUps);
  }

  protected startMessage(): string {
    return 'Preparing your follow-ups...';
  }

  /** The sweep is scheduled work, not student-initiated, so it has no job record. */
  override async process(job: Job): Promise<JobOutcome> {
    const { prepared, cancelled } = await prepareDueFollowUps(this.records.client);
    if (prepared > 0 || cancelled > 0) {
      console.warn(
        JSON.stringify({
          level: 'info',
          queue: QUEUE_NAMES.followUps,
          msg: `follow-up sweep: ${prepared} prepared, ${cancelled} stopped`,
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
