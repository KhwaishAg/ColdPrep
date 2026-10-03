import { Module } from '@nestjs/common';

/**
 * Analytics domain (SRS 3.4).
 *
 * Entities: MetricSnapshot, FunnelEvent
 *
 * Conversion rates, activity trends and the funnel. Built in 2.4.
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
export class AnalyticsModule {}
