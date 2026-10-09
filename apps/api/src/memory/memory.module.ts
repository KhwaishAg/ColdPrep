import { Module } from '@nestjs/common';
import { MemoryController } from './memory.controller';
import { MemoryService } from './memory.service';

/**
 * Memory domain (SRS 3.4).
 *
 * Entities: AssessmentRecord, Question, Weakness, Lesson
 *
 * Placement Memory: what was asked, what went wrong, what was learned, and the weaknesses that
 * repeat across rounds (FR-062, FR-063). Using them to shape preparation plans arrives in 5.3.
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  controllers: [MemoryController],
  providers: [MemoryService],
  exports: [MemoryService],
})
export class MemoryModule {}
