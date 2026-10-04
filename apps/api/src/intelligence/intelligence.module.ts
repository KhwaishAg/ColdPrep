import { Module } from '@nestjs/common';
import { IngestionController } from './ingestion.controller';
import { IngestionService } from './ingestion.service';
import { FitController } from './fit.controller';
import { FitService } from './fit.service';

/**
 * Intelligence domain (SRS 3.4).
 *
 * Entities: CompanySnapshot, FitAssessment, AIJob, SourceReference
 *
 * Company ingestion (3.1), fit analysis (3.2). The reading itself runs in the
 * worker through `@coldprep/ingestion`; this module validates requests, queues
 * them and serves what has been read.
 *
 * NFR-014: every call to an outside service goes through a port, so a provider
 * can be replaced without the domain noticing.
 */
@Module({
  controllers: [IngestionController, FitController],
  providers: [IngestionService, FitService],
  exports: [IngestionService, FitService],
})
export class IntelligenceModule {}
