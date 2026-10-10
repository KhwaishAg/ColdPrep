import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ALL_QUEUE_NAMES } from '@coldprep/shared';
import { WorkerModule } from './worker.module';
import { workerEnv } from './config';
import { serveMetrics } from './metrics';

/**
 * Worker bootstrap. No HTTP server: this process only consumes queues.
 */
async function bootstrap(): Promise<void> {
  const config = workerEnv();

  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: config.NODE_ENV === 'development' ? ['log', 'warn', 'error'] : ['warn', 'error'],
  });

  app.enableShutdownHooks();
  const metrics = serveMetrics(config.WORKER_METRICS_PORT, config.WORKER_METRICS_HOST);

  // A clean shutdown lets in-flight jobs finish rather than being retried,
  // which matters most for sends (FR-029).
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      metrics?.close();
      void app.close().then(() => process.exit(0));
    });
  }

  console.warn(
    `[worker] consuming ${ALL_QUEUE_NAMES.length} queues: ${ALL_QUEUE_NAMES.join(', ')}`,
  );
}

// A rejection nobody handled is a bug: say so and keep consuming. An exception nobody can reason
// about ends the process, which the platform restarts; BullMQ gives its active jobs back.
process.on('unhandledRejection', (reason) => {
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'unhandled rejection',
      err: reason instanceof Error ? reason.message : String(reason),
      time: new Date().toISOString(),
    }),
  );
});
process.on('uncaughtException', (error) => {
  console.error(
    JSON.stringify({
      level: 'fatal',
      msg: 'uncaught exception',
      err: error.message,
      time: new Date().toISOString(),
    }),
  );
  process.exit(1);
});

void bootstrap().catch((error: unknown) => {
  console.error('[worker] failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
