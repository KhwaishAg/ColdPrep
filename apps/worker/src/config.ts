import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

/**
 * The worker's environment. A subset of the API's: it needs the data stores,
 * the encryption key and the provider credentials, not the HTTP settings.
 * NFR-005 applies identically — secrets come from the environment.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1).startsWith('postgres'),
  REDIS_URL: z.string().min(1).startsWith('redis'),
  ENCRYPTION_KEY: z.string().min(1),
  // Key rotation (SRS 8.2): which version the key is, and the keys that came before it.
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  ENCRYPTION_KEYS_PREVIOUS: z.string().default(''),
  // The worker's own metrics and liveness listener (Step 6.3). 0 leaves it off.
  WORKER_METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(0),
  WORKER_METRICS_HOST: z.string().default('127.0.0.1'),
  LLM_PROVIDER: z.string().default('anthropic'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default(''),
  LLM_BASE_URL: z.string().default(''),

  // Company ingestion (step 3.1). The browser fallback is used when installed and
  // can be switched off; private-network reads are for tests only and are ignored
  // unless NODE_ENV is also `test`.
  INGESTION_BROWSER: z.enum(['true', 'false']).default('false'),
  INGESTION_ALLOW_PRIVATE_HOSTS: z.enum(['true', 'false']).default('false'),

  // Where attachments are read from when an email is sent (step 4.1). Optional: with no
  // storage settings a send with files fails with a sentence, and a send without them works.
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default(''),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true'),

  // Needed to refresh tokens and push calendar events (step 2.2). Optional: a provider
  // with no credentials is simply unavailable, never an error at startup.
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().default(''),
  MICROSOFT_CLIENT_ID: z.string().default(''),
  MICROSOFT_CLIENT_SECRET: z.string().default(''),
  MICROSOFT_TENANT_ID: z.string().default('common'),
  MICROSOFT_REDIRECT_URI: z.string().default(''),
});

export type WorkerEnv = z.infer<typeof schema>;

loadEnv({ path: path.resolve(process.cwd(), '../../.env'), quiet: true });
loadEnv({ quiet: true });

let cached: WorkerEnv | undefined;

export function workerEnv(): WorkerEnv {
  if (!cached) {
    const result = schema.safeParse(process.env);
    if (!result.success) {
      const problems = result.error.issues
        .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('\n');
      throw new Error(`Worker environment is not valid:\n${problems}`);
    }
    cached = result.data;
  }
  return cached;
}
