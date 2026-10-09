import { Module } from '@nestjs/common';
import { PreparationController } from './preparation.controller';
import { PreparationService } from './preparation.service';
import { SuggestionsService } from './suggestions.service';
import { TasksModule } from '../tasks/tasks.module';

/**
 * Preparation domain (SRS 3.4).
 *
 * Entities: PreparationPlan, Topic, TopicProgress, StudySession
 *
 * Preparation plans per company, application or round, and topic progress worked out from
 * the study time actually logged (FR-060, FR-061). Weaknesses and assessment records, and the
 * plans suggested from them, arrive in 5.2 and 5.3.
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  imports: [TasksModule],
  controllers: [PreparationController],
  providers: [PreparationService, SuggestionsService],
  exports: [PreparationService, SuggestionsService],
})
export class PreparationModule {}
