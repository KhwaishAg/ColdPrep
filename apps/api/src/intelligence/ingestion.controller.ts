import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ingestRequestSchema, type IngestRequest } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { IngestionService } from './ingestion.service';

/** The user id always comes from the session (NFR-007). */
@Controller()
export class IngestionController {
  constructor(private readonly service: IngestionService) {}

  /** Queues a read of a link or pasted text and returns a job id (SRS 6.6). */
  @Post('ingestion')
  @HttpCode(202)
  start(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(ingestRequestSchema)) body: IngestRequest,
  ) {
    return this.service.start(userId, body);
  }

  @Get('companies/:id/intelligence')
  intelligence(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.intelligence(userId, id);
  }
}
