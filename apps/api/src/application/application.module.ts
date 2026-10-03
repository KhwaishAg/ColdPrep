import { Module } from '@nestjs/common';

/**
 * Application domain (SRS 3.4).
 *
 * Entities: Application, ApplicationEvent, Outcome
 *
 * The pipeline and its event history (SRS 3.6, NFR-015). Built in 1.3.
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
export class ApplicationModule {}
