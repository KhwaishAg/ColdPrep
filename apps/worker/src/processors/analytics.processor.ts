import { InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { rebuildFunnelEvents, writeMetricSnapshots } from '@coldprep/db';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';

interface SnapshotJob {
  kind: 'SNAPSHOT';
}

/** Two in the morning, server time: after the day's last activity, before the next one. */
const NIGHTLY = '0 2 * * *';

/**
 * FR-070 to FR-074. Registers the nightly aggregation: one repeatable job that
 * refreshes every active student's snapshots, and collects expired idempotency
 * records. A student can also ask for their own to be refreshed now.
 */
@Injectable()
export class AnalyticsScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUE_NAMES.analytics) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'analytics-nightly',
      { pattern: NIGHTLY },
      {
        name: 'nightly',
        data: {},
        opts: { removeOnComplete: true, removeOnFail: 20, attempts: 1 },
      },
    );
  }
}

/**
 * Rebuilds the `FunnelEvent` projection and the `MetricSnapshot` rows (D-047).
 *
 * Both are derived from application history, so this job can run any number of
 * times and always lands on the same rows: the funnel log is deleted and rebuilt,
 * and a window's snapshots are replaced, never appended to. That is what makes it
 * safe to retry (NFR-004).
 */
@Processor(QUEUE_NAMES.analytics, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.analytics].concurrency,
})
export class AnalyticsProcessor extends BaseProcessor<SnapshotJob> {
  constructor(private readonly records: JobRecordService) {
    super(records, QUEUE_NAMES.analytics);
  }

  protected startMessage(): string {
    return 'Recalculating your numbers...';
  }

  /**
   * The nightly sweep is scheduled work, not something a student asked for, so it
   * has no job record; a student's own refresh goes through the base class as usual.
   */
  override async process(job: Job): Promise<JobOutcome> {
    if (job.name !== 'nightly') return super.process(job as EnvelopedJob<SnapshotJob>);

    const prisma = this.records.client;
    const students = await prisma.application.findMany({
      distinct: ['userId'],
      select: { userId: true },
    });

    let done = 0;
    for (const { userId } of students) {
      try {
        await this.refreshOne(userId);
        done += 1;
      } catch (error) {
        // One student's failure must not stop everyone else's night.
        console.error(
          JSON.stringify({
            level: 'error',
            queue: QUEUE_NAMES.analytics,
            msg: `nightly refresh failed: ${error instanceof Error ? error.message : 'unknown'}`,
            time: new Date().toISOString(),
          }),
        );
      }
    }

    const expired = await prisma.idempotencyRecord.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    console.warn(
      JSON.stringify({
        level: 'info',
        queue: QUEUE_NAMES.analytics,
        msg: `nightly analytics: ${done}/${students.length} students, ${expired.count} idempotency records collected`,
        time: new Date().toISOString(),
      }),
    );
    return {};
  }

  protected async handle(job: EnvelopedJob<SnapshotJob>): Promise<JobOutcome> {
    await this.progress(job, 30, 'Rebuilding your funnel history...');
    await this.refreshOne(job.data.userId);
    return {};
  }

  private async refreshOne(userId: string): Promise<void> {
    const prisma = this.records.client;
    await rebuildFunnelEvents(prisma, userId);
    await writeMetricSnapshots(prisma, userId);
  }
}
