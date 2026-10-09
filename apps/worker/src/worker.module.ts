import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ALL_QUEUE_NAMES } from '@coldprep/shared';
import { workerEnv } from './config';
import { JobRecordService } from './job-record.service';

import { MailSyncProcessor, MailSyncScheduler } from './processors/mail-sync.processor';
import { MailSendProcessor } from './processors/mail-send.processor';
import { ReminderScheduler, RemindersProcessor } from './processors/reminders.processor';
import { WorkerIntegrations } from './integrations.service';
import { FollowUpScheduler, FollowUpsProcessor } from './processors/follow-ups.processor';
import { AiProcessor } from './processors/ai.processor';
import { CompanyIngestionProcessor } from './processors/company-ingestion.processor';
import { AnalyticsProcessor, AnalyticsScheduler } from './processors/analytics.processor';
import { CalendarSyncProcessor } from './processors/calendar-sync.processor';
import { PrivacyProcessor } from './processors/privacy.processor';

/**
 * The worker process (SRS 3.3, 3.8).
 *
 * Consumers live here rather than in the API so a slow external call cannot
 * occupy an API instance's event loop, and so the two can scale separately
 * (NFR-010).
 */
@Module({
  imports: [
    BullModule.forRoot({
      connection: {
        url: workerEnv().REDIS_URL,
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
      },
    }),
    ...ALL_QUEUE_NAMES.map((name) => BullModule.registerQueue({ name })),
  ],
  providers: [
    JobRecordService,
    WorkerIntegrations,
    ReminderScheduler,
    MailSyncScheduler,
    MailSyncProcessor,
    MailSendProcessor,
    RemindersProcessor,
    FollowUpScheduler,
    FollowUpsProcessor,
    AiProcessor,
    CompanyIngestionProcessor,
    AnalyticsProcessor,
    AnalyticsScheduler,
    CalendarSyncProcessor,
    PrivacyProcessor,
  ],
})
export class WorkerModule {}
