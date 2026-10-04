import { Injectable } from '@nestjs/common';
import {
  CalendarSyncRunner,
  TokenCipher,
  TokenManager,
  createCalendarRegistry,
  createOAuthRegistry,
  type ProviderCredentials,
} from '@coldprep/integrations';
import { workerEnv } from './config';
import { JobRecordService } from './job-record.service';

/**
 * The worker's side of the integrations: refresh tokens and push events.
 *
 * Built lazily on first use, so a worker with no provider credentials still
 * starts and runs every other queue; a calendar job then fails with a sentence
 * that says the provider is not set up, rather than the whole process refusing
 * to boot.
 */
@Injectable()
export class WorkerIntegrations {
  private runner: CalendarSyncRunner | undefined;

  constructor(private readonly jobRecords: JobRecordService) {}

  get calendarSync(): CalendarSyncRunner {
    if (!this.runner) {
      const env = workerEnv();
      const credentials: ProviderCredentials = {
        ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI
          ? {
              google: {
                clientId: env.GOOGLE_CLIENT_ID,
                clientSecret: env.GOOGLE_CLIENT_SECRET,
                redirectUri: env.GOOGLE_REDIRECT_URI,
              },
            }
          : {}),
        ...(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET && env.MICROSOFT_REDIRECT_URI
          ? {
              microsoft: {
                clientId: env.MICROSOFT_CLIENT_ID,
                clientSecret: env.MICROSOFT_CLIENT_SECRET,
                tenantId: env.MICROSOFT_TENANT_ID,
                redirectUri: env.MICROSOFT_REDIRECT_URI,
              },
            }
          : {}),
      };
      const prisma = this.jobRecords.client;
      const tokens = new TokenManager(
        prisma,
        TokenCipher.fromBase64(env.ENCRYPTION_KEY),
        createOAuthRegistry(credentials),
      );
      this.runner = new CalendarSyncRunner(prisma, tokens, createCalendarRegistry(credentials));
    }
    return this.runner;
  }
}
