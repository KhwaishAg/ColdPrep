import { Injectable } from '@nestjs/common';
import { MetricsRegistry, processMetrics, type Labels } from '@coldprep/shared';
import { JobsService } from '../jobs/jobs.service';

/**
 * What the API reports about itself (NFR-013, NFR-003): request counts and latency by route
 * pattern and status class, errors by code, queue depth, and the process. Labels are bounded, so
 * nothing that identifies a student, an email or a company is ever a label.
 */
@Injectable()
export class MetricsService {
  private readonly registry = new MetricsRegistry();
  private readonly startedAt = Date.now();

  constructor(private readonly jobs: JobsService) {
    const r = this.registry;
    r.define('coldprep_http_requests_total', 'counter', 'Requests, by route pattern and status.');
    r.define('coldprep_http_request_duration_seconds', 'histogram', 'Time to answer, by route.');
    r.define('coldprep_errors_total', 'counter', 'Errors the API turned into a 5xx, by code.');
    r.define('coldprep_unhandled_total', 'counter', 'Unhandled rejections and exceptions.');
    r.define('coldprep_queue_jobs', 'gauge', 'Jobs in each queue, by state, read when scraped.');
    r.define('coldprep_queue_reachable', 'gauge', '1 when the job queue answers, else 0.');
  }

  request(method: string, route: string, status: number, seconds: number): void {
    const labels: Labels = { method, route, status: `${Math.floor(status / 100)}xx` };
    this.registry.inc('coldprep_http_requests_total', labels);
    this.registry.observe('coldprep_http_request_duration_seconds', { route }, seconds);
  }

  error(code: string): void {
    this.registry.inc('coldprep_errors_total', { code });
  }

  unhandled(kind: 'rejection' | 'exception'): void {
    this.registry.inc('coldprep_unhandled_total', { kind });
  }

  async render(): Promise<string> {
    processMetrics(this.registry, this.startedAt);
    this.registry.reset('coldprep_queue_jobs');
    const health = await this.jobs.queueHealth().catch(() => ({ reachable: false }));
    this.registry.set('coldprep_queue_reachable', {}, health.reachable ? 1 : 0);
    const counts = await this.jobs.queueCounts().catch(() => ({}));
    for (const [queue, states] of Object.entries(counts)) {
      for (const [state, n] of Object.entries(states as Record<string, number>)) {
        this.registry.set('coldprep_queue_jobs', { queue, state }, n);
      }
    }
    return this.registry.render();
  }
}
