import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { EXPORT_TTL_HOURS, QUEUE_NAMES, type ExportSummary } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../identity/auth.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';
import {
  OBJECT_STORAGE_PORT,
  type ObjectStoragePort,
} from '../profile/adapters/object-storage.port';

/**
 * Data export and account deletion (SRS 8.2, NFR-008, UI 30).
 *
 * An export is built in the background and kept for a day. Deleting an account asks for the
 * password again and the words "delete my account", signs the student out everywhere at once,
 * and then runs in the background: provider access is withdrawn, stored files are removed, and
 * the account and everything under it goes. The user id always comes from the session (NFR-007).
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  private summary(
    row: {
      id: string;
      status: string;
      createdAt: Date;
      expiresAt: Date | null;
      sizeBytes: number | null;
      counts: unknown;
    },
    now: Date,
  ): ExportSummary {
    const succeeded = row.status === 'SUCCEEDED';
    return {
      id: row.id,
      status: row.status as ExportSummary['status'],
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt?.toISOString() ?? null,
      sizeBytes: row.sizeBytes,
      counts: (row.counts as Record<string, number> | null) ?? null,
      downloadable: succeeded && row.expiresAt !== null && row.expiresAt > now,
    };
  }

  async exports(userId: string, now: Date = new Date()): Promise<ExportSummary[]> {
    const rows = await this.prisma.dataExport.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    return rows.map((r) => this.summary(r, now));
  }

  /** Starts an export, unless one is already being made, in which case that one is returned. */
  async requestExport(userId: string) {
    const running = await this.prisma.dataExport.findFirst({
      where: { userId, status: { in: ['QUEUED', 'RUNNING'] } },
    });
    if (running) return { exportId: running.id, job: null };

    const row = await this.prisma.dataExport.create({ data: { userId } });
    try {
      const job = await this.jobs.enqueue({
        queue: QUEUE_NAMES.privacy,
        name: 'export',
        userId,
        data: { kind: 'EXPORT', exportId: row.id },
        progressMessage: 'Gathering everything ColdPrep holds about you...',
      });
      await this.audit.record({
        userId,
        action: 'DATA_EXPORT_REQUESTED',
        entityType: 'DataExport',
        entityId: row.id,
      });
      return { exportId: row.id, job };
    } catch (error) {
      // Not queued, so not an export in progress.
      await this.prisma.dataExport.delete({ where: { id: row.id } }).catch(() => undefined);
      throw error;
    }
  }

  /** The file, for the student who asked for it, while its link lasts. */
  async download(userId: string, id: string, now: Date = new Date()) {
    const row = await this.prisma.dataExport.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundError('That export');
    if (row.status !== 'SUCCEEDED' || !row.storageKey) {
      throw new ConflictError('That export is not ready yet.');
    }
    if (!row.expiresAt || row.expiresAt <= now) {
      throw new NotFoundError('That export, which has expired. Ask for a new one');
    }
    const { body } = await this.storage.get(row.storageKey);
    const day = now.toISOString().slice(0, 10);
    return { body, fileName: `coldprep-export-${day}.json` };
  }

  /**
   * Removes exports past their day: the file first, then the row. Run on a schedule by the API,
   * and safe to run at any time.
   */
  async removeExpired(now: Date = new Date()): Promise<number> {
    const rows = await this.prisma.dataExport.findMany({
      where: { expiresAt: { lt: now }, storageKey: { not: null } },
      take: 100,
    });
    let removed = 0;
    for (const row of rows) {
      try {
        if (row.storageKey) await this.storage.delete(row.storageKey);
        await this.prisma.dataExport.update({
          where: { id: row.id },
          data: { storageKey: null, status: 'CANCELLED' },
        });
        removed += 1;
      } catch {
        // Tried again on the next run.
      }
    }
    return removed;
  }

  /**
   * Starts deletion. Checked here, not left to the screen: the password again (a session left
   * open on a shared machine is not enough to erase a placement season) and the typed words.
   */
  async deleteAccount(userId: string, input: { password: string }) {
    const account = await this.prisma.account.findFirst({
      where: { userId, providerId: 'credential' },
      select: { password: true },
    });
    if (!account?.password) {
      throw new ValidationError('This account has no password to check. Sign in again first.');
    }
    const context = await this.auth.auth.$context;
    const ok = await context.password.verify({ hash: account.password, password: input.password });
    if (!ok) throw new ValidationError('That password is not right.');

    // The record of the request goes with the account, so what stays is a one-way reference in
    // the log, which says it happened without saying to whom (NFR-013).
    await this.audit.record({
      userId,
      action: 'ACCOUNT_DELETION_REQUESTED',
      entityType: 'User',
      entityId: userId,
    });

    const job = await this.jobs.enqueue({
      queue: QUEUE_NAMES.privacy,
      name: 'delete-account',
      userId,
      data: { kind: 'DELETE_ACCOUNT' },
      // One deletion at a time, however often the button is pressed.
      idempotencyKey: `delete-account:${createHash('sha256').update(userId).digest('hex')}`,
      progressMessage: 'Disconnecting your accounts and removing your data...',
    });
    // Signed out everywhere, now: whoever else holds a session can no longer use the account.
    await this.prisma.session.deleteMany({ where: { userId } });
    return { job, hours: EXPORT_TTL_HOURS };
  }
}
