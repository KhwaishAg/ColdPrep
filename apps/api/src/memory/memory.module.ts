import { Module } from '@nestjs/common';

/**
 * Memory domain (SRS 3.4).
 *
 * Entities: AssessmentRecord, Question, Weakness, Lesson
 *
 * Placement Memory: what was asked, what went wrong, what was learned. Built in 5.2.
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
export class MemoryModule {}
