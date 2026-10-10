import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { env } from '../src/config/config.module';
import { JobsService } from '../src/jobs/jobs.service';
import { MetricsController } from '../src/observability/metrics.controller';
import { MetricsService } from '../src/observability/metrics.service';

/**
 * Step 6.3, NFR-013 and NFR-003: what the API says about itself, who may read it, and that
 * nothing identifying a student ever becomes a label.
 */
describe('observability', () => {
  let app: NestExpressApplication;
  const mutable = env() as { METRICS_TOKEN: string; NODE_ENV: string };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JobsService)
      .useValue({
        enqueue: () => Promise.resolve({ jobId: randomUUID(), queue: 'x', status: 'QUEUED' }),
        status: () => Promise.resolve({}),
        active: () => Promise.resolve([]),
        queueHealth: () => Promise.resolve({ reachable: true }),
        queueCounts: () =>
          Promise.resolve({ ai: { waiting: 3, active: 1, delayed: 0, failed: 2 } }),
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    const parseJson = json({ limit: '1mb' });
    app.use((req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/auth') ? next() : parseJson(req, res, next),
    );
    await app.init();
  }, 60_000);

  afterAll(async () => {
    mutable.METRICS_TOKEN = '';
    await app.close();
  });

  const scrape = () => request(app.getHttpServer()).get('/metrics');

  it('counts requests by route pattern and status class, and times them', async () => {
    await request(app.getHttpServer()).get('/me').expect(401);
    const res = await scrape().expect(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toMatch(
      /coldprep_http_requests_total\{method="GET",route="\/me",status="4xx"\} \d+/,
    );
    expect(res.text).toMatch(/coldprep_http_request_duration_seconds_count\{route="\/me"\} \d+/);
  });

  it('never puts an id from the address into a label', async () => {
    const id = randomUUID();
    await request(app.getHttpServer()).get(`/applications/${id}`).expect(401);
    await request(app.getHttpServer()).get(`/companies/${id}`).expect(401);
    await request(app.getHttpServer()).get(`/nothing-here/${id}`).expect(404);
    const res = await scrape().expect(200);
    expect(res.text).not.toContain(id);
    expect(res.text).toContain('route="/applications/:id"');
    expect(res.text).toContain('route="/companies/:id"');
    expect(res.text).toContain('route="unmatched"');
  });

  it('reports queue depth by state, and the process', async () => {
    const res = await scrape().expect(200);
    expect(res.text).toContain('coldprep_queue_jobs{queue="ai",state="waiting"} 3');
    expect(res.text).toContain('coldprep_queue_jobs{queue="ai",state="failed"} 2');
    expect(res.text).toContain('coldprep_queue_reachable 1');
    expect(res.text).toMatch(/coldprep_process_resident_memory_bytes \d+/);
  });

  it('does not list health checks or itself, which a monitor polls every minute', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await scrape().expect(200);
    const res = await scrape().expect(200);
    expect(res.text).not.toMatch(/route="\/health/);
    expect(res.text).not.toMatch(/route="\/metrics"/);
  });

  it('wants the token when one is set, and says nothing to a caller without it', async () => {
    mutable.METRICS_TOKEN = 'scrape-token-for-tests';
    try {
      await scrape().expect(401);
      await scrape().set('Authorization', 'Bearer not-the-token').expect(401);
      await scrape().set('Authorization', 'Bearer scrape-token-for-tests').expect(200);
    } finally {
      mutable.METRICS_TOKEN = '';
    }
  });

  it('is not there for anyone off the machine, and not at all in production without a token', async () => {
    const controller = app.get(MetricsController);
    const from = (remoteAddress: string) =>
      controller.scrape({ socket: { remoteAddress }, headers: {} } as never);
    await expect(from('203.0.113.9')).rejects.toThrow();
    const was = mutable.NODE_ENV;
    mutable.NODE_ENV = 'production';
    try {
      await expect(from('127.0.0.1')).rejects.toThrow();
    } finally {
      mutable.NODE_ENV = was;
    }
    await expect(from('127.0.0.1')).resolves.toContain('coldprep_process_uptime_seconds');
  });

  it('counts an error the API turned into a 5xx, by its code', async () => {
    app.get(MetricsService).error('INTERNAL_ERROR');
    const res = await scrape().expect(200);
    expect(res.text).toMatch(/coldprep_errors_total\{code="INTERNAL_ERROR"\} \d+/);
  });
});
