import { Global, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

/**
 * Observability (NFR-013, NFR-003). Global so the exception filter can count the errors it turns
 * into a 5xx without importing this module.
 */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [MetricsService],
  exports: [MetricsService],
})
export class ObservabilityModule implements NestModule {
  constructor(private readonly metrics: MetricsService) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply((req: Request, res: Response, next: NextFunction) => {
        const started = process.hrtime.bigint();
        res.on('finish', () => {
          const seconds = Number(process.hrtime.bigint() - started) / 1e9;
          // The pattern the router matched, `/applications/:id`, never the path with its ids.
          const matched = req.route as { path?: string } | undefined;
          const route = matched?.path
            ? `${req.baseUrl}${matched.path}`.replace(/\/$/, '') || '/'
            : 'unmatched';
          if (route === '/metrics' || route.startsWith('/health')) return;
          this.metrics.request(req.method, route, res.statusCode, seconds);
        });
        next();
      })
      .forRoutes('*splat');
  }
}
