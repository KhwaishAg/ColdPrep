import { Module } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Injectable } from '@nestjs/common';
import { ProfileModule } from '../profile/profile.module';
import { PrivacyController } from './privacy.controller';
import { PrivacyService } from './privacy.service';

/** Removes exports once their day is up (SRS 8.2): the file, then the link. */
@Injectable()
export class ExportCleanup {
  constructor(private readonly privacy: PrivacyService) {}

  @Cron('0 * * * *')
  async run(): Promise<void> {
    await this.privacy.removeExpired();
  }
}

/**
 * Privacy domain: data export and account deletion (SRS 8.2, NFR-008).
 *
 * The work itself runs in the worker (`privacy` queue); this validates the request, checks the
 * password, queues the job and serves the finished file to its owner.
 */
@Module({
  imports: [ProfileModule],
  controllers: [PrivacyController],
  providers: [PrivacyService, ExportCleanup],
  exports: [PrivacyService],
})
export class PrivacyModule {}
