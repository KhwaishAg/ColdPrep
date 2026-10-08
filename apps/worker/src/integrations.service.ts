import { Injectable } from '@nestjs/common';
import {
  CalendarSyncRunner,
  MailSendRunner,
  MailSyncRunner,
  S3AttachmentReader,
  TokenCipher,
  TokenManager,
  createCalendarRegistry,
  createMailRegistry,
  createOAuthRegistry,
  createReaderRegistry,
  type ProviderCredentials,
} from '@coldprep/integrations';
import { workerEnv } from './config';
import { JobRecordService } from './job-record.service';

/**
 * The worker's side of the integrations: refresh tokens, push calendar events and send
 * email.
 *
 * Built lazily on first use, so a worker with no provider credentials still starts and
 * runs every other queue; a calendar or mail job then fails with a sentence that says
 * the provider is not set up, rather than the whole process refusing to boot.
 */
@Injectable()
export class WorkerIntegrations {
  private calendar: CalendarSyncRunner | undefined;
  private mail: MailSendRunner | undefined;
  private sync: MailSyncRunner | undefined;

  constructor(private readonly jobRecords: JobRecordService) {}

  private credentials(): ProviderCredentials {
    const env = workerEnv();
    return {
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
  }

  private tokens(credentials: ProviderCredentials): TokenManager {
    return new TokenManager(
      this.jobRecords.client,
      TokenCipher.fromBase64(workerEnv().ENCRYPTION_KEY),
      createOAuthRegistry(credentials),
    );
  }

  /** Reads attachments from storage, or nothing when storage is not set up. */
  private attachmentReader(): S3AttachmentReader | null {
    const env = workerEnv();
    if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      return null;
    }
    return new S3AttachmentReader({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    });
  }

  get calendarSync(): CalendarSyncRunner {
    if (!this.calendar) {
      const credentials = this.credentials();
      this.calendar = new CalendarSyncRunner(
        this.jobRecords.client,
        this.tokens(credentials),
        createCalendarRegistry(credentials),
      );
    }
    return this.calendar;
  }

  get mailSync(): MailSyncRunner {
    if (!this.sync) {
      const credentials = this.credentials();
      this.sync = new MailSyncRunner(
        this.jobRecords.client,
        this.tokens(credentials),
        createReaderRegistry(credentials),
      );
    }
    return this.sync;
  }

  get mailSend(): MailSendRunner {
    if (!this.mail) {
      const credentials = this.credentials();
      this.mail = new MailSendRunner(
        this.jobRecords.client,
        this.tokens(credentials),
        createMailRegistry(credentials),
        () => new Date(),
        this.attachmentReader(),
      );
    }
    return this.mail;
  }
}
