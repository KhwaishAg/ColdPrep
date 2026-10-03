import { Module } from '@nestjs/common';

/**
 * Opportunity domain (SRS 3.4).
 *
 * Entities: Opportunity, Company, Contact, Requirement
 *
 * Companies, roles and contacts. Manual entry in 1.3; ingestion in 3.1.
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
export class OpportunityModule {}
