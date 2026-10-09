import { createHash } from 'node:crypto';
import { Processor } from '@nestjs/bullmq';
import {
  EXPORT_EXCLUDED_FIELDS,
  EXPORT_EXCLUDED_MODELS,
  EXPORT_TTL_HOURS,
  QUEUE_NAMES,
  QUEUE_POLICIES,
} from '@coldprep/shared';
import { buildDataExport } from '@coldprep/db';
import { eraseAccount } from '@coldprep/integrations';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';
import { WorkerIntegrations } from '../integrations.service';

type PrivacyJobData = { kind: 'EXPORT'; exportId: string } | { kind: 'DELETE_ACCOUNT' };

/**
 * Data export and account deletion (SRS 8.2, NFR-008).
 *
 * Both are slow and both touch things outside the database, so they run here and the student
 * is given a job to watch (NFR-002). Both are safe to run again: an export that already
 * finished is not rebuilt, and deleting an account that is gone is not an error (NFR-004).
 */
@Processor(QUEUE_NAMES.privacy, { concurrency: QUEUE_POLICIES[QUEUE_NAMES.privacy].concurrency })
export class PrivacyProcessor extends BaseProcessor<PrivacyJobData> {
  constructor(
    jobRecords: JobRecordService,
    private readonly integrations: WorkerIntegrations,
  ) {
    super(jobRecords, QUEUE_NAMES.privacy);
  }

  protected startMessage(job: EnvelopedJob<PrivacyJobData>): string {
    return job.data.kind === 'EXPORT'
      ? 'Gathering everything ColdPrep holds about you...'
      : 'Disconnecting your accounts and removing your data...';
  }

  protected async handle(job: EnvelopedJob<PrivacyJobData>): Promise<JobOutcome> {
    return job.data.kind === 'EXPORT'
      ? this.export(job as EnvelopedJob<PrivacyJobData> & { data: { exportId: string } })
      : this.deleteAccount(job);
  }

  private async export(
    job: EnvelopedJob<PrivacyJobData> & { data: { exportId: string } },
  ): Promise<JobOutcome> {
    const { userId, exportId } = job.data;
    const prisma = this.jobRecords.client;
    // Scoped by owner: the payload's user id is the only authority (NFR-007).
    const row = await prisma.dataExport.findFirst({ where: { id: exportId, userId } });
    if (!row) return { message: 'That export is not there any more.' };
    if (row.status === 'SUCCEEDED') return { message: 'Your export is ready.' };

    const store = this.integrations.objectStore();
    if (!store) {
      await prisma.dataExport.update({
        where: { id: row.id },
        data: { status: 'FAILED', failureReason: 'File storage is not set up.' },
      });
      throw Object.assign(new Error('File storage is not set up.'), { retryable: false });
    }

    try {
      await prisma.dataExport.update({ where: { id: row.id }, data: { status: 'RUNNING' } });
      await this.progress(job, 30, 'Reading your records...');
      const built = await buildDataExport(prisma, userId, {
        excludedModels: EXPORT_EXCLUDED_MODELS,
        excludedFields: EXPORT_EXCLUDED_FIELDS,
      });
      await this.progress(job, 70, 'Writing the file...');
      const body = Buffer.from(JSON.stringify(built.document, null, 2), 'utf8');
      const key = `exports/${userId}/${row.id}.json`;
      await store.put(key, body, 'application/json');
      await prisma.dataExport.update({
        where: { id: row.id },
        data: {
          status: 'SUCCEEDED',
          storageKey: key,
          sizeBytes: body.length,
          counts: built.counts,
          failureReason: null,
          expiresAt: new Date(Date.now() + EXPORT_TTL_HOURS * 3_600_000),
        },
      });
      await prisma.auditEvent.create({
        data: {
          userId,
          action: 'DATA_EXPORTED',
          entityType: 'DataExport',
          entityId: row.id,
          metadata: { records: Object.values(built.counts).reduce((a, b) => a + b, 0) },
        },
      });
      return {
        result: { entityType: 'DataExport', entityId: row.id },
        message: 'Your export is ready.',
      };
    } catch (error) {
      const final = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      if (final) {
        await prisma.dataExport
          .update({
            where: { id: row.id },
            data: { status: 'FAILED', failureReason: 'The export could not be made. Try again.' },
          })
          .catch(() => undefined);
      }
      throw error;
    }
  }

  /** The steps and their order are in `eraseAccount`, where they are tested. */
  private async deleteAccount(job: EnvelopedJob<PrivacyJobData>): Promise<JobOutcome> {
    const { userId } = job.data;
    const store = this.integrations.objectStore();
    const result = await eraseAccount(
      this.jobRecords.client,
      userId,
      {
        revokeAll: (id) => this.integrations.revokeAll(id),
        deletePrefix: store ? (prefix) => store.deletePrefix(prefix) : null,
      },
      (percent, message) => this.progress(job, percent, message),
    );
    if (!result.erased) return { message: 'That account is already deleted.' };

    // No name, no address: a one-way reference only, so the event can be matched to a request
    // without keeping who it was (NFR-013).
    this.log(
      'info',
      job.data.correlationId,
      `account deleted ref=${createHash('sha256').update(userId).digest('hex').slice(0, 12)} ` +
        `files=${result.files} revoked=${result.revoked} notRevoked=${result.notRevoked}`,
    );
    return { message: 'Your account and data have been removed.' };
  }
}
