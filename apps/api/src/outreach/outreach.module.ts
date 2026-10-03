import { Module } from '@nestjs/common';

/**
 * Outreach domain (SRS 3.4).
 *
 * Entities: Outreach, EmailDraft, EmailMessage, FollowUp
 *
 * Cold email: drafting, sending, replies, follow-ups. Built in 3.3, 4.1, 4.2, 4.3.
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class OutreachModule {}
