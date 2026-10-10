import { afterAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { jobFinished, serveMetrics, workerMetrics } from './metrics';

describe('worker metrics (NFR-013)', () => {
  let server: Server | undefined;
  afterAll(() => server?.close());

  it('counts attempts by queue and outcome, and times them', () => {
    jobFinished('ai', 'succeeded', 0.4);
    jobFinished('ai', 'retry', 1.2);
    jobFinished('ai', 'failed', 0.3);
    expect(workerMetrics.value('coldprep_jobs_total', { queue: 'ai', outcome: 'succeeded' })).toBe(
      1,
    );
    expect(workerMetrics.value('coldprep_jobs_total', { queue: 'ai', outcome: 'retry' })).toBe(1);
    expect(workerMetrics.render()).toContain('coldprep_job_duration_seconds_count{queue="ai"} 3');
  });

  it('is off unless a port is set, and serves metrics and liveness on loopback when it is', async () => {
    expect(serveMetrics(0, '127.0.0.1')).toBeUndefined();

    const port = 47_000 + Math.floor(Math.random() * 1_000);
    server = serveMetrics(port, '127.0.0.1');
    await new Promise((r) => setTimeout(r, 100));
    const metrics = await fetch(`http://127.0.0.1:${port}/metrics`);
    expect(metrics.status).toBe(200);
    expect(await metrics.text()).toContain('coldprep_process_uptime_seconds');
    const live = await fetch(`http://127.0.0.1:${port}/health/live`);
    expect(await live.json()).toEqual({ status: 'ok' });
    expect((await fetch(`http://127.0.0.1:${port}/anything-else`)).status).toBe(404);
  });
});
