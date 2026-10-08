import { Injectable } from '@nestjs/common';
import {
  cancelFollowUps,
  followUpsSentTo,
  prepareDueFollowUps,
  stopContacting,
} from '@coldprep/db';
import {
  DEFAULT_FOLLOW_UP_DELAY_DAYS,
  FOLLOW_UP_CAP,
  reasonText,
  type FollowUpSettingsInput,
  type RescheduleFollowUpInput,
  type StopContactInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OwnershipService } from '../common/ownership.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';

/**
 * Follow-ups, the stop-contact list and their settings (FR-028, FR-040, FR-043, SRS 7, 8.1).
 *
 * A follow-up here is a reminder with a draft: nothing in this service sends an email. When
 * the student wants one sent they open its draft, which is an ordinary outreach, and confirm
 * it the way they confirm any other. The user id always comes from the session (NFR-007).
 */
@Injectable()
export class FollowUpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly audit: AuditService,
  ) {}

  // ---- the list (inbox Follow-ups tab) ---------------------------------------------------

  /** What is waiting, soonest first with what is overdue at the top, and what recently closed. */
  async list(userId: string) {
    const select = {
      id: true,
      status: true,
      scheduledAt: true,
      sequenceNumber: true,
      cancelReason: true,
      cancelledAt: true,
      sentAt: true,
      followUpOutreachId: true,
      outreach: {
        select: {
          id: true,
          subject: true,
          sentAt: true,
          company: { select: { id: true, name: true } },
          opportunity: { select: { id: true, title: true } },
          applicationId: true,
          contact: { select: { id: true, name: true, email: true } },
        },
      },
    } as const;
    const [waiting, closed] = await Promise.all([
      this.prisma.followUp.findMany({
        where: { userId, status: 'SCHEDULED' },
        orderBy: { scheduledAt: 'asc' },
        take: 100,
        select,
      }),
      this.prisma.followUp.findMany({
        where: { userId, status: { not: 'SCHEDULED' } },
        orderBy: { updatedAt: 'desc' },
        take: 10,
        select,
      }),
    ]);
    const now = Date.now();
    const shape = (f: (typeof waiting)[number]) => ({
      id: f.id,
      status: f.status,
      sequenceNumber: f.sequenceNumber,
      scheduledAt: f.scheduledAt,
      overdue: f.status === 'SCHEDULED' && f.scheduledAt.getTime() < now,
      reason:
        f.status === 'CANCELLED' || f.status === 'SKIPPED' ? reasonText(f.cancelReason) : null,
      sentAt: f.sentAt,
      draftOutreachId: f.followUpOutreachId,
      company: f.outreach.company,
      contact: f.outreach.contact
        ? { id: f.outreach.contact.id, name: f.outreach.contact.name }
        : null,
      role: f.outreach.opportunity?.title ?? null,
      original: { id: f.outreach.id, subject: f.outreach.subject, sentAt: f.outreach.sentAt },
      applicationId: f.outreach.applicationId,
    });
    return {
      waiting: waiting.map(shape),
      overdue: waiting.filter((f) => f.scheduledAt.getTime() < now).length,
      recent: closed.map(shape),
      cap: FOLLOW_UP_CAP,
    };
  }

  // ---- one follow-up ------------------------------------------------------------------------

  private async owned(userId: string, id: string) {
    await this.ownership.assertOwned('followUp', id, userId, 'That follow-up');
    return this.prisma.followUp.findFirstOrThrow({ where: { id, userId } });
  }

  /** Writes the draft now instead of waiting for the due date, and says where it is. */
  async prepare(userId: string, id: string) {
    const follow = await this.owned(userId, id);
    if (follow.status !== 'SCHEDULED') {
      throw new ConflictError(
        `That follow-up is no longer waiting. ${reasonText(follow.cancelReason)}`,
      );
    }
    if (follow.followUpOutreachId) return { outreachId: follow.followUpOutreachId };

    await prepareDueFollowUps(this.prisma, new Date(), 1, { userId, followUpId: id });
    const after = await this.prisma.followUp.findFirstOrThrow({ where: { id, userId } });
    if (after.followUpOutreachId) return { outreachId: after.followUpOutreachId };
    // The same checks that stop a follow-up when it falls due stopped this one.
    throw new ConflictError(
      after.status === 'SCHEDULED'
        ? 'ColdPrep could not write that follow-up from your profile. Check the contact and the original email.'
        : `That follow-up is not needed. ${reasonText(after.cancelReason)}`,
    );
  }

  async reschedule(userId: string, id: string, input: RescheduleFollowUpInput) {
    const follow = await this.owned(userId, id);
    if (follow.status !== 'SCHEDULED') {
      throw new ConflictError('Only a follow-up that is still waiting can be moved.');
    }
    const when = new Date(input.scheduledAt);
    if (when.getTime() < Date.now() - 60_000) {
      throw new ValidationError('Choose a time that has not passed yet.');
    }
    return this.prisma.followUp.update({ where: { id }, data: { scheduledAt: when } });
  }

  async cancel(userId: string, id: string) {
    const follow = await this.owned(userId, id);
    if (follow.status !== 'SCHEDULED') {
      throw new ConflictError('That follow-up is not waiting any more.');
    }
    await cancelFollowUps(this.prisma, { id }, 'STUDENT');
    return { ok: true };
  }

  // ---- settings -------------------------------------------------------------------------------

  async settings(userId: string) {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { followUpsEnabled: true, followUpDelayDays: true },
    });
    return {
      enabled: profile?.followUpsEnabled ?? true,
      delayDays: profile?.followUpDelayDays ?? DEFAULT_FOLLOW_UP_DELAY_DAYS,
      cap: FOLLOW_UP_CAP,
    };
  }

  /**
   * Changes the delay and whether follow-ups are scheduled at all. Switching them off also
   * cancels the ones that were waiting: the student said they do not want them.
   */
  async saveSettings(userId: string, input: FollowUpSettingsInput) {
    await this.prisma.studentProfile.upsert({
      where: { userId },
      create: { userId, followUpsEnabled: input.enabled, followUpDelayDays: input.delayDays },
      update: { followUpsEnabled: input.enabled, followUpDelayDays: input.delayDays },
    });
    const cancelled = input.enabled ? 0 : await cancelFollowUps(this.prisma, { userId }, 'OFF');
    return { ...(await this.settings(userId)), cancelled };
  }

  // ---- stop-contact (SRS 7) -----------------------------------------------------------------

  async stops(userId: string) {
    return this.prisma.stopContact.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        reason: true,
        createdAt: true,
        contact: { select: { id: true, name: true, company: { select: { name: true } } } },
      },
    });
  }

  /** Nothing is sent to this person again, by hand or as a follow-up, until the student allows it. */
  async stop(userId: string, input: StopContactInput) {
    let email = input.email ?? null;
    let contactId: string | null = null;
    if (input.contactId) {
      await this.ownership.assertOwned('contact', input.contactId, userId, 'That contact');
      const contact = await this.prisma.contact.findFirstOrThrow({
        where: { id: input.contactId, userId },
        select: { id: true, email: true },
      });
      contactId = contact.id;
      email = contact.email ?? email;
    }
    if (!email) {
      throw new ValidationError(
        'ColdPrep needs an email address to stop contacting. Add one first.',
      );
    }
    const result = await stopContacting(this.prisma, {
      userId,
      email,
      contactId,
      reason: input.reason,
    });
    await this.audit.record({
      userId,
      action: 'STOP_CONTACT_SET',
      entityType: 'StopContact',
      entityId: result.id,
      // The address's domain only, never the address (NFR-013).
      metadata: { domain: email.split('@')[1] ?? null, cancelledFollowUps: result.cancelled },
    });
    return { id: result.id, cancelledFollowUps: result.cancelled };
  }

  async allow(userId: string, id: string) {
    const row = await this.prisma.stopContact.findFirst({
      where: { id, userId },
      select: { id: true, email: true },
    });
    if (!row) throw new NotFoundError('That entry');
    await this.prisma.stopContact.delete({ where: { id } });
    await this.audit.record({
      userId,
      action: 'STOP_CONTACT_CLEARED',
      entityType: 'StopContact',
      entityId: id,
      metadata: { domain: row.email.split('@')[1] ?? null },
    });
    return { ok: true };
  }

  /** How many follow-ups have already gone to a contact, for the screens that say so. */
  sentTo(userId: string, contactId: string | null) {
    return followUpsSentTo(this.prisma, userId, contactId);
  }
}
