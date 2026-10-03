import { Module } from '@nestjs/common';

/**
 * Campus domain (SRS 3.4).
 *
 * Entities: CampusDrive, EligibilityRule, CampusEvent
 *
 * On-campus drives, eligibility and process stages. Built in 2.1.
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
export class CampusModule {}
