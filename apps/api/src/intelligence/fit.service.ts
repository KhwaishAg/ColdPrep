import { Injectable } from '@nestjs/common';
import { latestFit, loadFitInputs } from '@coldprep/db';
import { QUEUE_NAMES, type FitRequest } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { OwnershipService } from '../common/ownership.service';

/**
 * Fit assessments (FR-023, SRS 11).
 *
 * Working one out may involve a model, so a request here only validates and queues
 * (NFR-002); the worker does it. Reading is cheap and answers three things the
 * screen needs: the latest assessment, how it has changed, and whether it is still
 * current, meaning the profile and the role are what they were when it was worked out.
 */
@Injectable()
export class FitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly ownership: OwnershipService,
  ) {}

  async start(userId: string, opportunityId: string, input: FitRequest) {
    await this.ownership.assertOwned('opportunity', opportunityId, userId, 'That role');
    return this.jobs.enqueue({
      queue: QUEUE_NAMES.ai,
      name: 'fit-assessment',
      userId,
      data: { kind: 'FIT_ASSESSMENT', opportunityId, useAi: input.useAi },
      progressMessage: 'Comparing against your profile...',
    });
  }

  async get(userId: string, opportunityId: string) {
    const loaded = await loadFitInputs(this.prisma, userId, opportunityId);
    if (!loaded) {
      await this.ownership.assertOwned('opportunity', opportunityId, userId, 'That role');
    }
    if (!loaded) return null;

    const [latest, history] = await Promise.all([
      latestFit(this.prisma, userId, opportunityId),
      this.prisma.fitAssessment.findMany({
        where: { userId, opportunityId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, score: true, band: true, createdAt: true, summaryIsAi: true },
      }),
    ]);

    return {
      latest,
      history,
      // The score no longer matches the profile or the role it was worked out from.
      stale: latest !== null && latest.inputsDigest !== loaded.digest,
      profileReady: loaded.profileReady,
      requirementCount: loaded.requirements.length,
    };
  }
}
