import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { markNotificationsReadSchema, type MarkNotificationsReadInput } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUserId() u: string, @Query('limit') limit?: string) {
    return this.notifications.list(u, Number(limit) || 30);
  }

  @Post('read')
  @HttpCode(200)
  markRead(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(markNotificationsReadSchema)) b: MarkNotificationsReadInput,
  ) {
    return this.notifications.markRead(u, b);
  }
}
