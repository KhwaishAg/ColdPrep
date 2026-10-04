import { Module } from '@nestjs/common';
import { ApplicationModule } from '../application/application.module';
import { CalendarModule } from '../calendar/calendar.module';
import { CampusController } from './campus.controller';
import { CampusService } from './campus.service';

/**
 * Campus domain (SRS 3.4): drives, eligibility rules, process stages and events
 * (FR-010 to FR-015).
 *
 * A drive is the campus view of an opportunity and its `ON_CAMPUS` application.
 * Stage changes go through `ApplicationService`, so the event-backed history
 * (NFR-015) has one writer.
 *
 * NFR-014: domain logic lives here; the eligibility rules and counts are pure
 * functions in `@coldprep/shared`. Calendar provider mirroring (2.2) will hang
 * off the `CalendarEvent` rows this module writes, behind its own port.
 */
@Module({
  imports: [ApplicationModule, CalendarModule],
  controllers: [CampusController],
  providers: [CampusService],
  exports: [CampusService],
})
export class CampusModule {}
