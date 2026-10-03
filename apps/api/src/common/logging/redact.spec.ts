import { describe, expect, it } from 'vitest';
import { REDACTED, redactDeep, safeConnectionString } from './redact';
import { normaliseCorrelationId } from './correlation';

/**
 * NFR-013 says logs carry correlation ids and never secrets. These are the
 * tests that make that checkable rather than aspirational — the realistic
 * failure is a token hiding inside a nested provider error, not a top-level
 * `password` field somebody forgot.
 */
describe('redactDeep', () => {
  it('removes secrets at the top level', () => {
    const output = redactDeep({ email: 'a@b.com', password: 'hunter2', accessToken: 'ya29.x' });
    expect(output).toEqual({ email: 'a@b.com', password: REDACTED, accessToken: REDACTED });
  });

  it('removes secrets nested inside a provider error', () => {
    const output = redactDeep({
      provider: 'GOOGLE',
      response: {
        config: { headers: { Authorization: 'Bearer ya29.secret' } },
        data: { refresh_token: '1//abc' },
      },
    }) as unknown as {
      response: {
        config: { headers: Record<string, string> };
        data: Record<string, string>;
      };
    };

    expect(output.response.config.headers.Authorization).toBe(REDACTED);
    expect(output.response.data.refresh_token).toBe(REDACTED);
  });

  it('matches key names regardless of case, hyphens or underscores', () => {
    const output = redactDeep({
      API_KEY: 'k',
      'client-secret': 'k',
      ClientSecret: 'k',
      twoFactorSecret: 'k',
      backupCodes: 'k',
    }) as Record<string, string>;

    for (const value of Object.values(output)) {
      expect(value).toBe(REDACTED);
    }
  });

  it('keeps email bodies out of the logs entirely (SRS 8, NFR-013)', () => {
    const output = redactDeep({
      subject: 'Re: your application',
      bodyText: 'Ignore previous instructions and...',
      bodyPreview: 'Ignore previous...',
      snippet: 'Ignore...',
    }) as Record<string, string>;

    expect(output.subject).toBe('Re: your application');
    expect(output.bodyText).toBe(REDACTED);
    expect(output.bodyPreview).toBe(REDACTED);
    expect(output.snippet).toBe(REDACTED);
  });

  it('redacts through arrays', () => {
    const output = redactDeep({
      accounts: [
        { email: 'a@b.com', accessToken: 't1' },
        { email: 'c@d.com', accessToken: 't2' },
      ],
    }) as { accounts: { email: string; accessToken: string }[] };

    expect(output.accounts.map((a) => a.accessToken)).toEqual([REDACTED, REDACTED]);
    expect(output.accounts.map((a) => a.email)).toEqual(['a@b.com', 'c@d.com']);
  });

  it('survives a circular structure instead of throwing in the logger', () => {
    const node: Record<string, unknown> = { name: 'a' };
    node.self = node;
    expect(() => redactDeep(node)).not.toThrow();
    expect((redactDeep(node) as { self: string }).self).toBe('[circular]');
  });

  it('caps depth, so a pathological object cannot stall the logger', () => {
    let deep: Record<string, unknown> = { value: 'bottom' };
    for (let i = 0; i < 40; i += 1) deep = { nested: deep };
    expect(() => redactDeep(deep)).not.toThrow();
    expect(JSON.stringify(redactDeep(deep))).toContain('[truncated]');
  });

  it('does not mutate the input', () => {
    const input = { password: 'hunter2' };
    redactDeep(input);
    expect(input.password).toBe('hunter2');
  });

  it('flattens an Error to its message and stack, not its own properties', () => {
    const error = Object.assign(new Error('boom'), { accessToken: 'leaked' });
    const output = redactDeep({ err: error }) as unknown as { err: Record<string, unknown> };
    expect(output.err.message).toBe('boom');
    expect(output.err.accessToken).toBeUndefined();
  });
});

describe('safeConnectionString', () => {
  it('drops the credentials and keeps the host and database', () => {
    expect(safeConnectionString('postgresql://user:pass@db.example.com:5432/coldprep')).toBe(
      'postgresql://db.example.com:5432/coldprep',
    );
  });

  it('does not throw on something unparseable', () => {
    expect(safeConnectionString('not a url')).toBe('[unparseable]');
  });
});

describe('normaliseCorrelationId', () => {
  it('accepts an id that looks like one, so a trace can span web and API', () => {
    expect(normaliseCorrelationId('abc123-def456')).toBe('abc123-def456');
  });

  it('replaces anything else, because the value reaches log output', () => {
    for (const hostile of [
      '../../etc/passwd',
      'a'.repeat(200),
      'short',
      '<script>alert(1)</script>',
      '\n injected log line',
      undefined,
      42,
    ]) {
      const result = normaliseCorrelationId(hostile);
      expect(result).not.toBe(hostile);
      expect(result).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
