import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ALL_QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { env } from '../config/config.module';
import { JobsService } from './jobs.service';
import { IdempotencyService } from './idempotency.service';
import { JobsController } from './jobs.controller';

/**
 * Queue wiring (NFR-002, NFR-004).
 *
 * The API only produces; consumers live in `apps/worker`, so a slow job cannot
 * take an API instance's event loop with it. Retry policy comes from the shared
 * registry, which both sides read.
 */
@Global()
@Module({
  imports: [
    BullModule.forRoot({
      connection: {
        url: env().REDIS_URL,
        // BullMQ requires this; without it a blocking command can throw mid-wait.
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
      },
    }),
    ...ALL_QUEUE_NAMES.map((name) =>
      BullModule.registerQueue({
        name,
        defaultJobOptions: {
          attempts: QUEUE_POLICIES[name].attempts,
          backoff: { type: 'exponential', delay: QUEUE_POLICIES[name].backoffDelayMs },
          removeOnComplete: { age: QUEUE_POLICIES[name].keepCompletedSeconds, count: 1000 },
          removeOnFail: { age: 60 * 60 * 24 * 7 },
        },
      }),
    ),
  ],
  controllers: [JobsController],
  providers: [JobsService, IdempotencyService],
  exports: [JobsService, IdempotencyService],
})
export class JobsModule {}
