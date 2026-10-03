import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import type { JobResult } from '@coldprep/shared';
import { JobsService } from './jobs.service';
import { AuthenticatedGuard, CurrentUserId } from '../common/decorators/current-user';

/**
 * SRS 6.6: long-running work returns a job id, and the client polls here.
 *
 * Every read is scoped to the signed-in user (NFR-007), so a job id from
 * another account reads as not found.
 */
@Controller('jobs')
@UseGuards(AuthenticatedGuard)
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  /** In-flight jobs, for the top-bar activity indicator. */
  @Get()
  active(@CurrentUserId() userId: string): Promise<JobResult[]> {
    return this.jobs.active(userId);
  }

  @Get(':id')
  status(@Param('id') id: string, @CurrentUserId() userId: string): Promise<JobResult> {
    return this.jobs.status(id, userId);
  }
}
