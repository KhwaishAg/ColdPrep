import { z } from 'zod';

/**
 * Environment validation.
 *
 * NFR-005: secrets are read from the environment, never from source. The
 * process refuses to start on an invalid or incomplete environment, so a
 * missing key is a startup failure rather than a 500 an hour later.
 *
 * Integration credentials are optional here on purpose: they are needed from
 * steps 2.2 and 4.1, and the matching feature reports them as not configured
 * rather than the whole API refusing to boot.
 */

const base64Key = (bytes: number) =>
  z
    .string()
    .min(1, 'required')
    .refine(
      (value) => {
        try {
          return Buffer.from(value, 'base64').length === bytes;
        } catch {
          return false;
        }
      },
      {
        message: `must be ${bytes} bytes of base64 — generate with: openssl rand -base64 ${bytes}`,
      },
    );

const booleanish = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.string().min(1).startsWith('postgres'),
  REDIS_URL: z.string().min(1).startsWith('redis'),

  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_ORIGIN: z.string().url().default('http://localhost:4000'),
  /** Strict CORS allowlist (SRS 8.2). Comma-separated; exact origins only. */
  WEB_ORIGIN: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  BETTER_AUTH_SECRET: base64Key(32),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:4000'),

  /** NFR-006: the key OAuth tokens are encrypted with at rest. */
  ENCRYPTION_KEY: base64Key(32),
  /** Rotation (SRS 8.2): which version `ENCRYPTION_KEY` is, and the keys that came before it. */
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  ENCRYPTION_KEYS_PREVIOUS: z.string().default(''),

  /** SRS 7: malware scanning of uploads. ClamAV (free, `--profile scan`), when its address is set. */
  CLAMAV_HOST: z.string().default(''),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  UPLOAD_SCAN: z.enum(['off', 'optional', 'required']).default('optional'),

  /**
   * FR-001: password-reset and verification email (D-125). Any SMTP server; both must be set or
   * nothing is sent. Free: a Gmail app password, or Brevo or Resend's free tier.
   */
  SYSTEM_MAIL_URL: z.string().default(''),
  SYSTEM_MAIL_FROM: z.string().default(''),

  /**
   * Same-origin deployment: the path the web app forwards to this API (`/backend`). Links the
   * API puts in email (password reset) are given this prefix so they reach it through the web
   * address. Empty when the API has its own address.
   */
  API_PUBLIC_PATH: z
    .string()
    .regex(/^(\/[A-Za-z0-9_-]+)?$/, 'API_PUBLIC_PATH is a path such as /backend, or empty')
    .default(''),

  /** `GET /metrics` needs `Authorization: Bearer` this value. Unset: loopback only, none in production. */
  METRICS_TOKEN: z.string().default(''),

  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: booleanish.default(true),

  // ---- optional until the step that needs them -----------------------------
  LLM_PROVIDER: z.string().default('anthropic'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default(''),
  LLM_BASE_URL: z.string().default(''),

  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().default(''),

  MICROSOFT_CLIENT_ID: z.string().default(''),
  MICROSOFT_CLIENT_SECRET: z.string().default(''),
  MICROSOFT_TENANT_ID: z.string().default('common'),
  MICROSOFT_REDIRECT_URI: z.string().default(''),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates `process.env`. On failure it prints which variables are wrong —
 * names only, never values, so a bad key cannot end up in a log or CI output
 * (NFR-013).
 */
export function validateEnv(raw: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(raw);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(
      `Environment is not valid. Fix these and restart:\n${problems}\n\n` +
        'See .env.example for the full list.',
    );
  }

  return result.data;
}

/** True when every credential a provider needs is present. */
export function isGoogleConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI);
}

export function isMicrosoftConfigured(env: Env): boolean {
  return Boolean(
    env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET && env.MICROSOFT_REDIRECT_URI,
  );
}

export function isLlmConfigured(env: Env): boolean {
  return Boolean(env.LLM_API_KEY && env.LLM_MODEL);
}
