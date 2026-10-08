import { Module } from '@nestjs/common';
import { ProfileModule } from '../profile/profile.module';
import { OutreachController } from './outreach.controller';
import { OutreachService } from './outreach.service';

/**
 * Outreach domain (SRS 3.4).
 *
 * Entities: Outreach, EmailDraft, EmailMessage, FollowUp
 *
 * Cold email: drafting (3.3), then sending, replies and follow-ups (4.1, 4.2, 4.3).
 * Writing a draft runs in the worker through `@coldprep/ingestion`; this module
 * validates requests, queues them and serves drafts with their checks.
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  imports: [ProfileModule],
  controllers: [OutreachController],
  providers: [OutreachService],
  exports: [OutreachService],
})
export class OutreachModule {}
