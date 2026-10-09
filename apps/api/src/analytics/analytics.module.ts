import { Module } from '@nestjs/common';
import { CalendarModule } from '../calendar/calendar.module';
import { PreparationModule } from '../preparation/preparation.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

/**
 * Analytics domain (SRS 3.4). Step 1.4 adds the dashboard and funnel reads,
 * derived from application events; metric snapshots and the aggregation job
 * arrive in 2.4.
 */
@Module({
  imports: [CalendarModule, PreparationModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
