import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  calendarEventSchema,
  calendarPreferencesSchema,
  calendarRangeQuerySchema,
  syncRequestSchema,
  updateCalendarEventSchema,
  type CalendarEventInput,
  type CalendarPreferencesInput,
  type CalendarRangeQuery,
  type SyncRequest,
  type UpdateCalendarEventInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { CalendarService } from './calendar.service';

/** The calendar (UI §23), reminders (FR-045) and the push to a provider (FR-044). */
@Controller('calendar')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Post('events')
  create(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(calendarEventSchema)) b: CalendarEventInput,
  ) {
    return this.calendar.create(u, b);
  }

  @Get('events')
  range(
    @CurrentUserId() u: string,
    @Query(new ZodPipe(calendarRangeQuerySchema)) q: CalendarRangeQuery,
  ) {
    return this.calendar.range(u, q);
  }

  // Declared before `:id`, which would otherwise swallow it.
  @Get('events/upcoming')
  upcoming(@CurrentUserId() u: string, @Query('limit') limit?: string) {
    return this.calendar.upcoming(u, Number(limit) || 20);
  }

  @Get('events/:id')
  get(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.calendar.get(u, id);
  }

  @Patch('events/:id')
  update(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateCalendarEventSchema)) b: UpdateCalendarEventInput,
  ) {
    return this.calendar.update(u, id, b);
  }

  @Delete('events/:id')
  @HttpCode(204)
  async remove(@CurrentUserId() u: string, @Param('id') id: string) {
    await this.calendar.remove(u, id);
  }

  /** "Add to calendar", for one event or all of an application's upcoming ones. */
  @Post('sync')
  @HttpCode(202)
  sync(@CurrentUserId() u: string, @Body(new ZodPipe(syncRequestSchema)) b: SyncRequest) {
    return this.calendar.sync(u, b);
  }

  @Get('preferences')
  preferences(@CurrentUserId() u: string) {
    return this.calendar.preferences(u);
  }

  @Patch('preferences')
  updatePreferences(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(calendarPreferencesSchema)) b: CalendarPreferencesInput,
  ) {
    return this.calendar.updatePreferences(u, b);
  }
}
