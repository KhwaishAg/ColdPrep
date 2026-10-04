import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { fitRequestSchema, type FitRequest } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { NotFoundError } from '../common/errors';
import { ZodPipe } from '../common/zod-pipe';
import { FitService } from './fit.service';

/** The user id always comes from the session (NFR-007). */
@Controller('opportunities')
export class FitController {
  constructor(private readonly service: FitService) {}

  /** Queues a fit assessment and returns a job id (SRS 6.6, SRS 10). */
  @Post(':id/fit-assessment')
  @HttpCode(202)
  start(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(fitRequestSchema)) body: FitRequest,
  ) {
    return this.service.start(userId, id, body);
  }

  @Get(':id/fit')
  async get(@CurrentUserId() userId: string, @Param('id') id: string) {
    const fit = await this.service.get(userId, id);
    if (!fit) throw new NotFoundError('That role');
    return fit;
  }
}
