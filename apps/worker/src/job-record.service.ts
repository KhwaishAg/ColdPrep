import { Injectable } from '@nestjs/common';
import { PrismaClient, createPgAdapter } from '@coldprep/db';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { workerEnv } from './config';

/**
 * The worker's view of a job's durable record.
 *
 * The API writes a `JobRecord` when it queues work; the worker updates it as
 * the job runs. That is what lets the status endpoint report real progress
 * text (UI 37) and still answer after Redis has dropped the job.
 */
@Injectable()
export class JobRecordService implements OnModuleInit, OnModuleDestroy {
  private readonly prisma: PrismaClient;

  constructor() {
    this.prisma = new PrismaClient({
      adapter: createPgAdapter(workerEnv().DATABASE_URL, 5),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.prisma.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }

  get client(): PrismaClient {
    return this.prisma;
  }

  async markRunning(jobRecordId: string, progressMessage?: string): Promise<void> {
    await this.update(jobRecordId, {
      status: 'RUNNING',
      startedAt: new Date(),
      progressMessage: progressMessage ?? null,
    });
  }

  /**
   * UI 37 wants "Comparing against your experience...", not "Loading...". The
   * message is written by the processor at each meaningful step.
   */
  async progress(jobRecordId: string, percent: number, message: string): Promise<void> {
    await this.update(jobRecordId, {
      progress: Math.max(0, Math.min(100, Math.round(percent))),
      progressMessage: message,
    });
  }

  async markSucceeded(
    jobRecordId: string,
    result?: { entityType: string; entityId: string },
    message?: string,
  ): Promise<void> {
    await this.update(jobRecordId, {
      status: 'SUCCEEDED',
      progress: 100,
      progressMessage: message ?? null,
      finishedAt: new Date(),
      resultEntityType: result?.entityType ?? null,
      resultEntityId: result?.entityId ?? null,
    });
  }

  /**
   * `willRetry` is the difference between "working on it" and "this failed".
   * Only the final attempt sets FAILED, so the UI does not show an error for a
   * job that is about to succeed on retry (NFR-004).
   */
  async markFailed(
    jobRecordId: string,
    reason: string,
    attemptsMade: number,
    willRetry: boolean,
  ): Promise<void> {
    await this.update(jobRecordId, {
      status: willRetry ? 'RUNNING' : 'FAILED',
      attemptsMade,
      // A user-facing sentence, not a provider dump (NFR-013, UI 40).
      failureReason: reason,
      finishedAt: willRetry ? null : new Date(),
    });
  }

  private async update(jobRecordId: string, data: Record<string, unknown>): Promise<void> {
    try {
      await this.prisma.jobRecord.update({ where: { id: jobRecordId }, data: data as never });
    } catch {
      // A job whose record has been deleted (account deletion, retention) must
      // not crash the worker. The job itself is already idempotent.
    }
  }
}
