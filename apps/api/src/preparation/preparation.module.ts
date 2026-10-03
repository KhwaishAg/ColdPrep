import { Module } from '@nestjs/common';

/**
 * Preparation domain (SRS 3.4).
 *
 * Entities: PreparationPlan, Topic, TopicProgress, StudySession
 *
 * Preparation plans and topic progress. Built in 5.1.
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
export class PreparationModule {}
