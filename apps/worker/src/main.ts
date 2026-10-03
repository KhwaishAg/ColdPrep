import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ALL_QUEUE_NAMES } from '@coldprep/shared';
import { WorkerModule } from './worker.module';
import { workerEnv } from './config';

/**
 * Worker bootstrap. No HTTP server: this process only consumes queues.
 */
async function bootstrap(): Promise<void> {
  const config = workerEnv();

  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: config.NODE_ENV === 'development' ? ['log', 'warn', 'error'] : ['warn', 'error'],
  });

  app.enableShutdownHooks();

  // A clean shutdown lets in-flight jobs finish rather than being retried,
  // which matters most for sends (FR-029).
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void app.close().then(() => process.exit(0));
    });
  }

  console.warn(
    `[worker] consuming ${ALL_QUEUE_NAMES.length} queues: ${ALL_QUEUE_NAMES.join(', ')}`,
  );
}

void bootstrap().catch((error: unknown) => {
  console.error('[worker] failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
