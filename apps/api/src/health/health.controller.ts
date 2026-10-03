import { Controller, Get, HttpCode } from '@nestjs/common';
import type { Health } from '@coldprep/shared';
import { Public } from '../common/decorators/public';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';

/**
 * Health endpoints, split by what the caller needs.
 *
 * `/health/live` says the process is up and is what a platform restarts on.
 * `/health` checks the dependencies and is what uptime monitoring reads
 * (NFR-003). Neither requires authentication, and neither reveals a hostname,
 * a version of a dependency or a connection string.
 */
@Controller('health')
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  @Public()
  @Get('live')
  @HttpCode(200)
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Public()
  @Get()
  async readiness(): Promise<Health> {
    const checks: Health['checks'] = [];

    checks.push(await timed('database', () => this.prisma.ping()));
    checks.push(
      await timed('queue', async () => {
        const { reachable } = await this.jobs.queueHealth();
        if (!reachable) throw new Error('unreachable');
      }),
    );

    const down = checks.filter((check) => check.status === 'down');

    return {
      // The API serves reads without Redis, so a queue outage is degraded
      // rather than down. Losing the database is down.
      status: down.some((check) => check.name === 'database')
        ? 'down'
        : down.length > 0
          ? 'degraded'
          : 'ok',
      version: process.env.npm_package_version ?? '0.1.0',
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
      checks,
    };
  }
}

async function timed(name: string, check: () => Promise<void>): Promise<Health['checks'][number]> {
  const started = performance.now();
  try {
    await check();
    return { name, status: 'ok', latencyMs: Math.round(performance.now() - started) };
  } catch {
    // The reason stays out of the response: a health endpoint is public.
    return { name, status: 'down', latencyMs: null, detail: 'check failed' };
  }
}
