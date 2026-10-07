import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  draftRequestSchema,
  setRecipientSchema,
  updateDraftSchema,
  type DraftRequest,
  type SetRecipientInput,
  type UpdateDraftInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { OutreachService } from './outreach.service';

/** The user id always comes from the session (NFR-007). Nothing here sends an email. */
@Controller('outreach')
export class OutreachController {
  constructor(private readonly service: OutreachService) {}

  /** Queues a draft and returns a job id (SRS 6.6). */
  @Post('draft')
  @HttpCode(202)
  start(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(draftRequestSchema)) body: DraftRequest,
  ) {
    return this.service.start(userId, body);
  }

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.service.list(userId);
  }

  @Get(':id')
  get(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.get(userId, id);
  }

  /** The student's own edit, kept as a new version beside the one it came from. */
  @Patch(':id/draft')
  save(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateDraftSchema)) body: UpdateDraftInput,
  ) {
    return this.service.saveDraft(userId, id, body);
  }

  @Post(':id/draft/restore/:version')
  @HttpCode(200)
  restore(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.service.restore(userId, id, version);
  }

  @Patch(':id/recipient')
  recipient(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(setRecipientSchema)) body: SetRecipientInput,
  ) {
    return this.service.setRecipient(userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.remove(userId, id);
  }
}
