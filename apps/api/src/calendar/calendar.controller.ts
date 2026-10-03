import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { quickEventSchema, type QuickEventInput } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { CalendarService } from './calendar.service';

@Controller('calendar/events')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Post()
  create(@CurrentUserId() u: string, @Body(new ZodPipe(quickEventSchema)) b: QuickEventInput) {
    return this.calendar.create(u, b);
  }

  @Get('upcoming')
  upcoming(@CurrentUserId() u: string, @Query('limit') limit?: string) {
    return this.calendar.upcoming(u, Number(limit) || 20);
  }
}
