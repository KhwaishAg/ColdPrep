import { Module } from '@nestjs/common';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';

/**
 * Calendar domain (SRS 3.4): scheduling and reminders. Provider adapters
 * (Google, Microsoft) sit behind `adapters/calendar-provider.port.ts` and arrive
 * in step 2.2; until then every event is local (SRS 6.3).
 */
@Module({
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
