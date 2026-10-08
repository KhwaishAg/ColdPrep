import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  followUpSettingsSchema,
  rescheduleFollowUpSchema,
  stopContactSchema,
  type FollowUpSettingsInput,
  type RescheduleFollowUpInput,
  type StopContactInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { FollowUpsService } from './follow-ups.service';

/**
 * Follow-ups (FR-028). Nothing here sends an email: a follow-up's draft is an ordinary email
 * that the student opens and confirms. The user id always comes from the session (NFR-007).
 */
@Controller('follow-ups')
export class FollowUpsController {
  constructor(private readonly service: FollowUpsService) {}

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.service.list(userId);
  }

  @Get('settings')
  settings(@CurrentUserId() userId: string) {
    return this.service.settings(userId);
  }

  @Put('settings')
  saveSettings(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(followUpSettingsSchema)) body: FollowUpSettingsInput,
  ) {
    return this.service.saveSettings(userId, body);
  }

  /** Writes the draft now rather than at the due date. */
  @Post(':id/prepare')
  @HttpCode(200)
  prepare(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.prepare(userId, id);
  }

  @Patch(':id')
  reschedule(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(rescheduleFollowUpSchema)) body: RescheduleFollowUpInput,
  ) {
    return this.service.reschedule(userId, id, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.cancel(userId, id);
  }
}

/** The stop-contact list (SRS 7): people ColdPrep will not send to again. */
@Controller('stop-contacts')
export class StopContactsController {
  constructor(private readonly service: FollowUpsService) {}

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.service.stops(userId);
  }

  @Post()
  stop(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(stopContactSchema)) body: StopContactInput,
  ) {
    return this.service.stop(userId, body);
  }

  @Delete(':id')
  allow(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.allow(userId, id);
  }
}
