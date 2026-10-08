import { Module } from '@nestjs/common';
import { FollowUpsController, StopContactsController } from './follow-ups.controller';
import { FollowUpsService } from './follow-ups.service';

/**
 * Follow-ups domain (SRS 3.4): scheduled reminders with a draft attached, the cap, and the
 * stop-contact list (FR-028, SRS 7, SRS 8.1).
 *
 * Scheduling happens when an email is sent, cancellation when a reply is read, and drafting
 * in the worker; this module serves them and lets the student change them. It never sends.
 */
@Module({
  controllers: [FollowUpsController, StopContactsController],
  providers: [FollowUpsService],
  exports: [FollowUpsService],
})
export class FollowUpsModule {}
