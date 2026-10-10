import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { env } from '../config/config.module';
import { Public } from '../common/decorators/public';
import { MetricsService } from './metrics.service';

/**
 * `GET /metrics`, for a scraper. It is not a page for a student and it is not behind a session, so
 * it has its own rule: with `METRICS_TOKEN` set it needs `Authorization: Bearer <token>`; with none
 * set it answers only a caller on the same machine (development, or a scraper beside the API),
 * and in production with no token it does not exist. The reverse proxy must not publish it
 * (`deploy/Caddyfile` does not).
 */
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async scrape(@Req() req: Request): Promise<string> {
    const { METRICS_TOKEN, NODE_ENV } = env();
    if (METRICS_TOKEN) {
      const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
      const a = Buffer.from(given);
      const b = Buffer.from(METRICS_TOKEN);
      if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    } else {
      const from = req.socket.remoteAddress ?? '';
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(from);
      if (NODE_ENV === 'production' || !local) throw new NotFoundException();
    }
    return this.metrics.render();
  }
}
