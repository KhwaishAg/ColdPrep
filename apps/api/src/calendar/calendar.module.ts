import { Module } from '@nestjs/common';

/**
 * Calendar domain (SRS 3.4).
 *
 * Entities: CalendarEvent, Reminder
 *
 * Scheduling and reminders, mirrored to Google and Microsoft. Built in 2.2.
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class CalendarModule {}
