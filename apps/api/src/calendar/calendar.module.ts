import { Module } from '@nestjs/common';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';

/**
 * Calendar domain (SRS 3.4): scheduling, reminders and the push to a connected
 * calendar. Provider calls live in `@coldprep/integrations` behind ports and run
 * in the worker (NFR-002, NFR-014); this module only writes local truth and queues.
 */
@Module({
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
