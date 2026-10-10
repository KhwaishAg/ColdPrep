/**
 * Metrics (NFR-013, Step 6.3): counters, gauges and histograms in the Prometheus text format, with
 * no dependency, so the API and the worker report the same way and any free scraper (Prometheus,
 * Grafana Agent, Grafana Cloud's free tier, or `curl`) can read them.
 *
 * Labels are for what is bounded: a route pattern, a status class, a queue name. Never a user id,
 * an email address, a company or a URL: a label value is stored forever and shown to whoever can
 * read the page.
 */
export type Labels = Record<string, string>;

const DEFAULT_BUCKETS_SECONDS = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

interface Family {
  type: 'counter' | 'gauge' | 'histogram';
  help: string;
  buckets?: number[];
  series: Map<string, Series>;
}
interface Series {
  labels: Labels;
  value: number;
  counts?: number[];
  sum?: number;
  count?: number;
}

const key = (labels: Labels): string =>
  Object.keys(labels)
    .sort()
    .map((k) => `${k}=${labels[k]}`)
    .join('\u0000');

const escapeLabel = (value: string): string =>
  value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');

const formatLabels = (labels: Labels): string => {
  const names = Object.keys(labels).sort();
  return names.length
    ? `{${names.map((n) => `${n}="${escapeLabel(labels[n] ?? '')}"`).join(',')}}`
    : '';
};

export class MetricsRegistry {
  private readonly families = new Map<string, Family>();

  /** Declares a metric. Calling it again with the same name is harmless. */
  define(name: string, type: Family['type'], help: string, buckets?: number[]): void {
    if (this.families.has(name)) return;
    this.families.set(name, {
      type,
      help,
      buckets: type === 'histogram' ? (buckets ?? DEFAULT_BUCKETS_SECONDS) : undefined,
      series: new Map(),
    });
  }

  inc(name: string, labels: Labels = {}, by = 1): void {
    const s = this.series(name, labels);
    s.value += by;
  }

  set(name: string, labels: Labels, value: number): void {
    this.series(name, labels).value = value;
  }

  observe(name: string, labels: Labels, seconds: number): void {
    const family = this.families.get(name);
    if (!family?.buckets) return;
    const s = this.series(name, labels);
    s.counts ??= family.buckets.map(() => 0);
    s.sum = (s.sum ?? 0) + seconds;
    s.count = (s.count ?? 0) + 1;
    family.buckets.forEach((bound, i) => {
      if (seconds <= bound) (s.counts as number[])[i] = ((s.counts as number[])[i] ?? 0) + 1;
    });
  }

  /** Forgets every series of a metric; used for gauges that are re-read on each scrape. */
  reset(name: string): void {
    this.families.get(name)?.series.clear();
  }

  /** The value of one series, for tests and for the worker's own summary. */
  value(name: string, labels: Labels = {}): number {
    return this.families.get(name)?.series.get(key(labels))?.value ?? 0;
  }

  render(): string {
    const lines: string[] = [];
    for (const [name, family] of this.families) {
      lines.push(`# HELP ${name} ${family.help}`, `# TYPE ${name} ${family.type}`);
      for (const s of family.series.values()) {
        if (family.type === 'histogram') {
          (family.buckets ?? []).forEach((bound, i) => {
            lines.push(
              `${name}_bucket${formatLabels({ ...s.labels, le: String(bound) })} ${s.counts?.[i] ?? 0}`,
            );
          });
          lines.push(
            `${name}_bucket${formatLabels({ ...s.labels, le: '+Inf' })} ${s.count ?? 0}`,
            `${name}_sum${formatLabels(s.labels)} ${s.sum ?? 0}`,
            `${name}_count${formatLabels(s.labels)} ${s.count ?? 0}`,
          );
        } else {
          lines.push(`${name}${formatLabels(s.labels)} ${s.value}`);
        }
      }
    }
    return `${lines.join('\n')}\n`;
  }

  private series(name: string, labels: Labels): Series {
    const family = this.families.get(name);
    if (!family) throw new Error(`Metric ${name} was not defined.`);
    const k = key(labels);
    let s = family.series.get(k);
    if (!s) {
      s = { labels, value: 0 };
      family.series.set(k, s);
    }
    return s;
  }
}

/** The metrics both processes report, so a dashboard can read the two the same way. */
export function processMetrics(registry: MetricsRegistry, startedAt: number): void {
  registry.define('coldprep_process_uptime_seconds', 'gauge', 'Seconds since the process started.');
  registry.define('coldprep_process_resident_memory_bytes', 'gauge', 'Resident memory.');
  registry.define('coldprep_process_heap_used_bytes', 'gauge', 'Used V8 heap.');
  registry.set('coldprep_process_uptime_seconds', {}, Math.round((Date.now() - startedAt) / 1000));
  const memory = process.memoryUsage();
  registry.set('coldprep_process_resident_memory_bytes', {}, memory.rss);
  registry.set('coldprep_process_heap_used_bytes', {}, memory.heapUsed);
}

/** `200` → `2xx`: a status class is a bounded label, a status code is nearly so. */
export const statusClass = (status: number): string => `${Math.floor(status / 100)}xx`;
