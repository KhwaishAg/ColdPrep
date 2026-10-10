import { createServer, type Server } from 'node:http';
import { MetricsRegistry, processMetrics } from '@coldprep/shared';

/**
 * What the worker reports about itself (NFR-013, NFR-003): jobs by queue and outcome, how long
 * they took, and the process. The worker has no HTTP server of its own, so when
 * `WORKER_METRICS_PORT` is set it opens one small listener for a scraper and a liveness probe,
 * bound to loopback unless `WORKER_METRICS_HOST` says otherwise (a container network).
 */
const startedAt = Date.now();
export const workerMetrics = new MetricsRegistry();

workerMetrics.define('coldprep_jobs_total', 'counter', 'Job attempts, by queue and outcome.');
workerMetrics.define(
  'coldprep_job_duration_seconds',
  'histogram',
  'Time a job attempt took.',
  [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
);

/** `retry` is an attempt that failed and will run again; `failed` is the last one. */
export function jobFinished(
  queue: string,
  outcome: 'succeeded' | 'retry' | 'failed',
  seconds: number,
): void {
  workerMetrics.inc('coldprep_jobs_total', { queue, outcome });
  workerMetrics.observe('coldprep_job_duration_seconds', { queue }, seconds);
}

export function serveMetrics(port: number, host: string): Server | undefined {
  if (!port) return undefined;
  const server = createServer((req, res) => {
    if (req.url === '/health/live') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
      return;
    }
    if (req.url === '/metrics') {
      processMetrics(workerMetrics, startedAt);
      res
        .writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' })
        .end(workerMetrics.render());
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(port, host);
  return server;
}
