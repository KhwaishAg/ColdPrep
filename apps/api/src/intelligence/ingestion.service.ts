import { Injectable } from '@nestjs/common';
import { QUEUE_NAMES, type IngestRequest } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { OwnershipService } from '../common/ownership.service';
import { NotConfiguredError, ConflictError, NotFoundError } from '../common/errors';
import { env } from '../config/config.module';
import { isLlmConfigured } from '../config/env';

/**
 * Company ingestion (FR-020, FR-021, FR-022, SRS 6.5).
 *
 * Reading a page is slow and external, so a request here only validates and
 * queues (NFR-002). The worker does the reading, and every fact it keeps carries
 * its source, retrieval time and confidence. This service also answers what has
 * been read about a company so far.
 */
@Injectable()
export class IngestionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly ownership: OwnershipService,
  ) {}

  async start(userId: string, input: IngestRequest) {
    if (input.companyId) {
      await this.ownership.assertOwned('company', input.companyId, userId, 'That company');
    }

    // Pasted text has nothing to read without a model; links still give the page's own details.
    if (input.mode === 'PASTED_COMPANY' || input.mode === 'PASTED_POSTING') {
      if (!isLlmConfigured(env())) throw new NotConfiguredError('The AI service');
      const profile = await this.prisma.studentProfile.findUnique({
        where: { userId },
        select: { aiEnabled: true },
      });
      if (profile && !profile.aiEnabled) {
        throw new ConflictError('AI features are turned off in Settings → AI Preferences.');
      }
    }

    return this.jobs.enqueue({
      queue: QUEUE_NAMES.companyIngestion,
      name: 'ingest',
      userId,
      data: { request: input },
      progressMessage:
        input.mode === 'JOB_URL'
          ? 'Reading the job posting...'
          : input.mode === 'COMPANY_URL'
            ? 'Reading the company page...'
            : 'Reading what you pasted...',
    });
  }

  /** What has been read about a company, and where each part came from (FR-021). */
  async intelligence(userId: string, companyId: string) {
    await this.ownership.assertOwned('company', companyId, userId, 'That company');

    const [latest, history, sources] = await Promise.all([
      this.prisma.companySnapshot.findFirst({
        where: { companyId, userId },
        orderBy: { retrievedAt: 'desc' },
        select: {
          id: true,
          summary: true,
          isAiGenerated: true,
          promptVersion: true,
          modelVersion: true,
          retrievedAt: true,
          confidence: true,
          hiringSignalFound: true,
          isDemo: true,
          data: true,
        },
      }),
      this.prisma.companySnapshot.findMany({
        where: { companyId, userId },
        orderBy: { retrievedAt: 'desc' },
        take: 10,
        select: { id: true, retrievedAt: true, hiringSignalFound: true },
      }),
      this.prisma.sourceReference.findMany({
        where: { companyId, userId },
        orderBy: { retrievedAt: 'desc' },
        take: 30,
        select: {
          id: true,
          url: true,
          title: true,
          source: true,
          excerpt: true,
          retrievedAt: true,
          confidence: true,
          fetchSkipped: true,
          skipReason: true,
          snapshotId: true,
          isDemo: true,
        },
      }),
    ]);

    return { latest, history, sources };
  }

  async company(userId: string, companyId: string) {
    const row = await this.prisma.company.findFirst({
      where: { id: companyId, userId },
      select: { id: true },
    });
    if (!row) throw new NotFoundError('That company');
    return row;
  }
}
