import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { APPLICATION_CHANNELS } from '@coldprep/shared';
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

  @Get('funnel')
  funnel(
    @CurrentUserId() u: string,
    @Query(new ZodPipe(funnelQuery)) q: z.infer<typeof funnelQuery>,
  ) {
    return this.analytics.funnel(u, q.channel);
  }
}
