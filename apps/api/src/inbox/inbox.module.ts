import { Module } from '@nestjs/common';
import { ApplicationModule } from '../application/application.module';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';

/**
 * Inbox domain (SRS 3.4): replies, what they look like, and the student's say over what
 * they change (FR-031 to FR-036).
 *
 * Reading the mailbox is the worker's job, behind the provider readers in
 * `@coldprep/integrations`; this module serves what was read and applies a suggestion
 * only when the student confirms it.
 */
@Module({
  imports: [ApplicationModule],
  controllers: [InboxController],
  providers: [InboxService],
  exports: [InboxService],
})
export class InboxModule {}
