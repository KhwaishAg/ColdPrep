import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  confirmSuggestionSchema,
  inboxQuerySchema,
  type ConfirmSuggestionInput,
  type InboxQuery,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { InboxService } from './inbox.service';

/**
 * The Placement Inbox (UI 22). The user id always comes from the session (NFR-007). Nothing
 * here sends an email; the only thing that changes an application is `confirm`.
 */
@Controller('inbox')
export class InboxController {
  constructor(private readonly service: InboxService) {}

  @Get('status')
  status(@CurrentUserId() userId: string) {
    return this.service.status(userId);
  }

  @Get()
  list(@CurrentUserId() userId: string, @Query(new ZodPipe(inboxQuerySchema)) query: InboxQuery) {
    return this.service.list(userId, query);
  }

  @Get('messages/:id')
  thread(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.thread(userId, id);
  }

  @Get('applications/:id/emails')
  applicationEmails(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.applicationEmails(userId, id);
  }

  /** Looks at the inbox now, and returns a job id (NFR-002). */
  @Post('sync')
  @HttpCode(202)
  sync(@CurrentUserId() userId: string) {
    return this.service.sync(userId);
  }

  @Post('suggestions/:id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(confirmSuggestionSchema)) body: ConfirmSuggestionInput,
  ) {
    return this.service.confirm(userId, id, body);
  }

  @Post('suggestions/:id/ignore')
  @HttpCode(200)
  ignore(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.ignore(userId, id);
  }

  /** Deletes every reply ColdPrep has stored (NFR-008). */
  @Delete('synced')
  deleteSynced(@CurrentUserId() userId: string) {
    return this.service.deleteSynced(userId);
  }
}
