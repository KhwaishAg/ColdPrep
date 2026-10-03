import { Module } from '@nestjs/common';
import { ApplicationController } from './application.controller';
import { ApplicationService } from './application.service';

/**
 * Application domain (SRS 3.4): the pipeline and its event history (SRS 3.6,
 * NFR-015). Status is event-backed; `Application.stage` is a cache.
 */
@Module({
  controllers: [ApplicationController],
  providers: [ApplicationService],
  exports: [ApplicationService],
})
export class ApplicationModule {}
