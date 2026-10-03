import { Module } from '@nestjs/common';

/**
 * Intelligence domain (SRS 3.4).
 *
 * Entities: CompanySnapshot, FitAssessment, AIJob, SourceReference
 *
 * Company ingestion, fit analysis and the AI abstraction. Built in 1.2 (AI layer), 3.1, 3.2.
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
export class IntelligenceModule {}
