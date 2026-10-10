import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { APPLICATION_CHANNELS, analyticsQuerySchema, type AnalyticsQuery } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { AnalyticsService } from './analytics.service';

const funnelQuery = z.object({ channel: z.enum([...APPLICATION_CHANNELS, 'ALL']).default('ALL') });

/** SRS §10: GET /analytics/dashboard and GET /analytics/funnel. */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('dashboard')
  dashboard(@CurrentUserId() u: string) {
    return this.analytics.dashboard(u);
  }

  /** UI §28: the Placement Analytics page, with period and filters (FR-074). */
  @Get('overview')
  overview(
    @CurrentUserId() u: string,
    @Query(new ZodPipe(analyticsQuerySchema)) q: AnalyticsQuery,
  ) {
    return this.analytics.overview(u, q);
  }

  /** The last seven days against the seven before, and up to three things to do next. */
  @Get('weekly-review')
  weeklyReview(@CurrentUserId() u: string) {
    return this.analytics.weeklyReview(u);
  }

  @Get('snapshots')
  snapshots(@CurrentUserId() u: string, @Query('metric') metric?: string) {
    return this.analytics.snapshots(u, metric);
  }

  /** Recompute the stored figures now, as a background job. */
  @Post('refresh')
  @HttpCode(202)
  refresh(@CurrentUserId() u: string) {
    return this.analytics.refresh(u);
  }

  @Get('funnel')
  funnel(
    @CurrentUserId() u: string,
    @Query(new ZodPipe(funnelQuery)) q: z.infer<typeof funnelQuery>,
  ) {
    return this.analytics.funnel(u, q.channel);
  }
}
