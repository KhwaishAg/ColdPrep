import { describe, expect, it } from 'vitest';
import { isGoogleConfigured, isLlmConfigured, isMicrosoftConfigured, validateEnv } from './env';

/**
 * NFR-005: secrets come from the environment and the process refuses to start
 * without a valid one. These tests pin the refusal, because the failure mode
 * they prevent is a 32-byte key silently defaulting to something short.
 */

const valid = {
  DATABASE_URL: 'postgresql://coldprep:coldprep@localhost:5432/coldprep',
  REDIS_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: Buffer.alloc(32, 1).toString('base64'),
  ENCRYPTION_KEY: Buffer.alloc(32, 2).toString('base64'),
  S3_ENDPOINT: 'http://localhost:9000',
  S3_BUCKET: 'coldprep-documents',
  S3_ACCESS_KEY_ID: 'coldprep',
  S3_SECRET_ACCESS_KEY: 'coldprep-dev-secret',
};

describe('validateEnv', () => {
  it('accepts a complete environment and applies the defaults', () => {
    const env = validateEnv({ ...valid } as NodeJS.ProcessEnv);
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it('refuses to start when a required variable is missing', () => {
    const { DATABASE_URL: _omitted, ...incomplete } = valid;
    expect(() => validateEnv(incomplete as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
  });

  it('names the variables at fault without printing their values', () => {
    try {
      validateEnv({ ...valid, ENCRYPTION_KEY: 'too-short' } as NodeJS.ProcessEnv);
      expect.unreachable('should have thrown');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('ENCRYPTION_KEY');
      expect(message).not.toContain('too-short');
    }
  });

  it('requires the token-encryption key to be a real 32 bytes (NFR-006)', () => {
    for (const bad of ['', 'short', Buffer.alloc(16).toString('base64'), 'not base64 !!']) {
      expect(() => validateEnv({ ...valid, ENCRYPTION_KEY: bad } as NodeJS.ProcessEnv)).toThrow(
        /ENCRYPTION_KEY/,
      );
    }
  });

  it('parses the CORS allowlist into exact origins (SRS 8.2)', () => {
    const env = validateEnv({
      ...valid,
      WEB_ORIGIN: 'http://localhost:3000, https://app.coldprep.dev',
    } as NodeJS.ProcessEnv);
    expect(env.WEB_ORIGIN).toEqual(['http://localhost:3000', 'https://app.coldprep.dev']);
  });

  it('leaves the development auth bypass off unless it is set explicitly', () => {
    expect(validateEnv({ ...valid } as NodeJS.ProcessEnv).ALLOW_DEV_AUTH).toBe(false);
    expect(
      validateEnv({ ...valid, ALLOW_DEV_AUTH: 'true' } as NodeJS.ProcessEnv).ALLOW_DEV_AUTH,
    ).toBe(true);
  });

  it('rejects a port that is not a port', () => {
    for (const bad of ['0', '70000', 'abc']) {
      expect(() => validateEnv({ ...valid, API_PORT: bad } as NodeJS.ProcessEnv)).toThrow();
    }
  });
});

describe('provider configuration checks', () => {
  it('reports a provider as unconfigured rather than failing startup', () => {
    const env = validateEnv({ ...valid } as NodeJS.ProcessEnv);
    expect(isGoogleConfigured(env)).toBe(false);
    expect(isMicrosoftConfigured(env)).toBe(false);
    expect(isLlmConfigured(env)).toBe(false);
  });

  it('reports a provider as configured once every part is present', () => {
    const env = validateEnv({
      ...valid,
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_REDIRECT_URI: 'http://localhost:4000/integrations/google/callback',
      LLM_API_KEY: 'key',
      LLM_MODEL: 'claude-sonnet-5-5',
    } as NodeJS.ProcessEnv);

    expect(isGoogleConfigured(env)).toBe(true);
    expect(isLlmConfigured(env)).toBe(true);
    // Microsoft is still untouched, so it must still read as unconfigured.
    expect(isMicrosoftConfigured(env)).toBe(false);
  });
});
