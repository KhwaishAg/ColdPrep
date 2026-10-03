import { describe, expect, it } from 'vitest';
import { domainSchema, httpUrlSchema, paginationQuerySchema } from './common';
import { QUEUE_POLICIES, backoffDelay } from '../queues';
import { APPLICATION_STAGES, STAGE_ORDER, TERMINAL_STAGES } from '../enums';
import { STAGE_LABELS } from '../labels';

describe('domainSchema', () => {
  it('normalises the shapes a student is likely to paste', () => {
    for (const input of [
      'https://www.Stripe.com/careers',
      'HTTP://stripe.com',
      'www.stripe.com',
      ' stripe.com ',
    ]) {
      expect(domainSchema.parse(input)).toBe('stripe.com');
    }
  });

  it('keeps subdomains, which are distinct companies often enough to matter', () => {
    expect(domainSchema.parse('careers.google.com')).toBe('careers.google.com');
  });

  it('rejects things that are not domains', () => {
    for (const input of ['stripe', 'not a domain', '', '.com', 'stripe..com']) {
      expect(domainSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe('httpUrlSchema', () => {
  it('accepts http and https only', () => {
    expect(httpUrlSchema.safeParse('https://example.com/jobs/1').success).toBe(true);
    expect(httpUrlSchema.safeParse('http://example.com').success).toBe(true);
  });

  it('rejects other schemes, which the ingestion layer must never fetch', () => {
    for (const input of ['file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.com']) {
      expect(httpUrlSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe('paginationQuerySchema', () => {
  it('defaults the page size and coerces a querystring number', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 25 });
    expect(paginationQuerySchema.parse({ limit: '50' }).limit).toBe(50);
  });

  it('caps the page size so one request cannot pull the whole table', () => {
    expect(paginationQuerySchema.safeParse({ limit: 500 }).success).toBe(false);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially between attempts', () => {
    const first = backoffDelay(1, 1000, 1_000_000);
    const fourth = backoffDelay(4, 1000, 1_000_000);
    // With full jitter each sample is in [half, full], so compare the floors.
    expect(first).toBeGreaterThanOrEqual(500);
    expect(first).toBeLessThanOrEqual(1000);
    expect(fourth).toBeGreaterThanOrEqual(4000);
    expect(fourth).toBeLessThanOrEqual(8000);
  });

  it('never exceeds the ceiling', () => {
    for (let attempt = 1; attempt <= 40; attempt += 1) {
      expect(backoffDelay(attempt, 2000, 60_000)).toBeLessThanOrEqual(60_000);
    }
  });

  it('jitters, so simultaneous retries do not align', () => {
    const samples = new Set(Array.from({ length: 40 }, () => backoffDelay(5, 2000)));
    expect(samples.size).toBeGreaterThan(1);
  });
});

describe('queue policies', () => {
  it('covers every queue', () => {
    for (const [name, policy] of Object.entries(QUEUE_POLICIES)) {
      expect(policy.attempts, name).toBeGreaterThanOrEqual(1);
      expect(policy.concurrency, name).toBeGreaterThanOrEqual(1);
      expect(policy.timeoutMs, name).toBeGreaterThan(0);
    }
  });

  it('sends mail one at a time — a false sent state is worse than a slow one', () => {
    expect(QUEUE_POLICIES['mail-send'].concurrency).toBe(1);
  });
});

describe('application stages', () => {
  it('has a label, icon and tone for every stage (UI 46: never colour alone)', () => {
    for (const stage of APPLICATION_STAGES) {
      const descriptor = STAGE_LABELS[stage];
      expect(descriptor.label, stage).toBeTruthy();
      expect(descriptor.icon, stage).toBeTruthy();
      expect(descriptor.tone, stage).toBeTruthy();
    }
  });

  it('orders the funnel without the terminal states', () => {
    expect(STAGE_ORDER).not.toContain('REJECTED');
    expect(STAGE_ORDER).not.toContain('WITHDRAWN');
    for (const stage of STAGE_ORDER) {
      expect(APPLICATION_STAGES).toContain(stage);
    }
  });

  it('treats accepted, rejected and withdrawn as terminal', () => {
    expect([...TERMINAL_STAGES].sort()).toEqual(['ACCEPTED', 'REJECTED', 'WITHDRAWN']);
  });
});
