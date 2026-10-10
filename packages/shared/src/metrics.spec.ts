import { describe, expect, it } from 'vitest';
import { MetricsRegistry, processMetrics, statusClass } from './metrics';

describe('metrics in the Prometheus text format (NFR-013)', () => {
  it('counts, by label, and renders HELP, TYPE and one line per series', () => {
    const m = new MetricsRegistry();
    m.define('coldprep_http_requests_total', 'counter', 'Requests.');
    m.inc('coldprep_http_requests_total', { route: '/applications', status: '2xx' });
    m.inc('coldprep_http_requests_total', { route: '/applications', status: '2xx' });
    m.inc('coldprep_http_requests_total', { route: '/applications', status: '5xx' });
    expect(m.value('coldprep_http_requests_total', { route: '/applications', status: '2xx' })).toBe(
      2,
    );
    expect(m.render()).toBe(
      [
        '# HELP coldprep_http_requests_total Requests.',
        '# TYPE coldprep_http_requests_total counter',
        'coldprep_http_requests_total{route="/applications",status="2xx"} 2',
        'coldprep_http_requests_total{route="/applications",status="5xx"} 1',
        '',
      ].join('\n'),
    );
  });

  it('puts an observation in every bucket it fits, and sums and counts them', () => {
    const m = new MetricsRegistry();
    m.define('latency_seconds', 'histogram', 'Latency.', [0.1, 0.5, 1]);
    m.observe('latency_seconds', { route: '/a' }, 0.05);
    m.observe('latency_seconds', { route: '/a' }, 0.4);
    m.observe('latency_seconds', { route: '/a' }, 3);
    const text = m.render();
    expect(text).toContain('latency_seconds_bucket{le="0.1",route="/a"} 1');
    expect(text).toContain('latency_seconds_bucket{le="0.5",route="/a"} 2');
    expect(text).toContain('latency_seconds_bucket{le="1",route="/a"} 2');
    expect(text).toContain('latency_seconds_bucket{le="+Inf",route="/a"} 3');
    expect(text).toContain('latency_seconds_count{route="/a"} 3');
    expect(text).toContain('latency_seconds_sum{route="/a"} 3.45');
  });

  it('escapes quotes, backslashes and newlines in a label so a value cannot forge a line', () => {
    const m = new MetricsRegistry();
    m.define('x_total', 'counter', 'x');
    m.inc('x_total', { route: 'a"b\\c\nfake_metric 1' });
    const body = m.render().split('\n');
    expect(body.some((l) => l.startsWith('fake_metric'))).toBe(false);
    expect(body.find((l) => l.startsWith('x_total'))).toBe(
      'x_total{route="a\\"b\\\\c\\nfake_metric 1"} 1',
    );
  });

  it('lets a gauge be set again and cleared, and refuses a metric nobody defined', () => {
    const m = new MetricsRegistry();
    m.define('queue_depth', 'gauge', 'Depth.');
    m.set('queue_depth', { queue: 'ai' }, 4);
    m.set('queue_depth', { queue: 'ai' }, 1);
    expect(m.value('queue_depth', { queue: 'ai' })).toBe(1);
    m.reset('queue_depth');
    expect(m.value('queue_depth', { queue: 'ai' })).toBe(0);
    expect(() => m.inc('nope')).toThrow(/not defined/);
  });

  it('reports the process, and names status classes', () => {
    const m = new MetricsRegistry();
    processMetrics(m, Date.now() - 5_000);
    expect(m.value('coldprep_process_uptime_seconds')).toBeGreaterThanOrEqual(5);
    expect(m.value('coldprep_process_resident_memory_bytes')).toBeGreaterThan(0);
    expect([200, 302, 404, 503].map(statusClass)).toEqual(['2xx', '3xx', '4xx', '5xx']);
  });
});
