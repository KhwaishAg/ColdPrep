import { Module } from '@nestjs/common';
import { OpportunityController } from './opportunity.controller';
import { OpportunityService } from './opportunity.service';

/**
 * Opportunity domain (SRS 3.4): companies, contacts and roles. Manual entry in
 * 1.3; ingestion from a URL arrives in 3.1 behind the web-fetch port.
 */
@Module({
  controllers: [OpportunityController],
  providers: [OpportunityService],
  exports: [OpportunityService],
})
export class OpportunityModule {}
