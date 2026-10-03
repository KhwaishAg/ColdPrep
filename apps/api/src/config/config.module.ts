import { Global, Module } from '@nestjs/common';
import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { type Env, validateEnv } from './env';

/** Injection token for the validated, typed environment. */
export const ENV = 'COLDPREP_ENV';

// One .env at the repo root serves web, API and worker, so there is a single
// place a secret can live and a single place to check it is not committed.
// A real environment variable always wins over the file.
loadEnv({ path: path.resolve(process.cwd(), '../../.env'), quiet: true });
loadEnv({ quiet: true });

let cached: Env | undefined;

/**
 * The validated environment. Parsed once per process; anything that cannot be
 * injected (bootstrap, migrations, scripts) reads it through here rather than
 * touching `process.env` directly.
 */
export function env(): Env {
  cached ??= validateEnv(process.env);
  return cached;
}

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: env }],
  exports: [ENV],
})
export class AppConfigModule {}
