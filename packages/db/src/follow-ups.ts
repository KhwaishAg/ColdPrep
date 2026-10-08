import {
  FOLLOW_UP_CAP,
  buildDraftContext,
  blocking,
  checkDraft,
  followUpDueAt,
  DEFAULT_FOLLOW_UP_DELAY_DAYS,
  isTerminal,
  templateFollowUp,
} from '@coldprep/shared';
import type { Prisma, PrismaClient } from '../generated/prisma';
import { loadDraftSource } from './outreach';

/**
 * Follow-ups (FR-028, SRS 7, SRS 8.1), shared by the API, the send runner, the sync and the
 * worker so every one of them applies the same rules.
 *
 * A follow-up is a reminder with a draft; this file never sends anything. What stops it being
 * a runaway is all here: a hard cap per contact, the stop-contact list, and cancellation as
 * soon as anyone replies. Everything is scoped by `userId` (NFR-007) and safe to run twice.
 */
type Db = PrismaClient | Prisma.TransactionClient;

export const FOLLOW_UP_DRAFT_VERSION = 'follow-up-template@1';

/** Whether this address is on the stop-contact list. */
export async function isStopped(db: Db, userId: string, email: string | null): Promise<boolean> {
  if (!email) return false;
  const row = await db.stopContact.findUnique({
    where: { userId_email: { userId, email: email.trim().toLowerCase() } },
    select: { id: true },
  });
  return Boolean(row);
}

/** How many follow-ups have already gone to this contact, across everything written to them. */
export async function followUpsSentTo(
  db: Db,
  userId: string,
  contactId: string | null,
): Promise<number> {
  if (!contactId) return 0;
  return db.followUp.count({ where: { userId, contactId, status: 'SENT' } });
}

export type NotScheduled = 'OFF' | 'STOPPED' | 'CAP' | 'DUPLICATE' | 'NO_CONTACT';

/**
 * Schedules the next follow-up after an email goes out. `rootOutreachId` is the first email in
 * the conversation (a follow-up's own sends count against the same one), and `afterSequence`
 * is how many follow-ups have been sent for it already (0 after the first email).
 *
 * It only makes a record. When it falls due the worker writes a draft, and the student reads it
 * and confirms it before anything is sent.
 */
export async function scheduleFollowUp(
  db: Db,
  args: {
    userId: string;
    rootOutreachId: string;
    contactId: string | null;
    recipientEmail: string | null;
    sentAt: Date;
    afterSequence: number;
  },
): Promise<{ scheduled: true; id: string } | { scheduled: false; reason: NotScheduled }> {
  const { userId } = args;
  if (!args.contactId) return { scheduled: false, reason: 'NO_CONTACT' };

  const profile = await db.studentProfile.findUnique({
    where: { userId },
    select: { followUpsEnabled: true, followUpDelayDays: true },
  });
  if (profile && !profile.followUpsEnabled) return { scheduled: false, reason: 'OFF' };
  if (await isStopped(db, userId, args.recipientEmail))
    return { scheduled: false, reason: 'STOPPED' };

  const sequence = args.afterSequence + 1;
  if (
    sequence > FOLLOW_UP_CAP ||
    (await followUpsSentTo(db, userId, args.contactId)) >= FOLLOW_UP_CAP
  ) {
    return { scheduled: false, reason: 'CAP' };
  }
  const waiting = await db.followUp.findFirst({
    where: { userId, outreachId: args.rootOutreachId, status: 'SCHEDULED' },
    select: { id: true },
  });
  if (waiting) return { scheduled: false, reason: 'DUPLICATE' };

  const row = await db.followUp.create({
    data: {
      userId,
      outreachId: args.rootOutreachId,
      contactId: args.contactId,
      sequenceNumber: sequence,
      scheduledAt: followUpDueAt(
        args.sentAt,
        profile?.followUpDelayDays ?? DEFAULT_FOLLOW_UP_DELAY_DAYS,
      ),
    },
    select: { id: true },
  });
  return { scheduled: true, id: row.id };
}

/** Cancels follow-ups that have not gone, and says why. Returns how many were cancelled. */
export async function cancelFollowUps(
  db: Db,
  where: Prisma.FollowUpWhereInput,
  reason: string,
): Promise<number> {
  const result = await db.followUp.updateMany({
    where: { ...where, status: 'SCHEDULED' },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
  });
  return result.count;
}

/**
 * A reply has arrived from someone the student wrote to: nothing more is sent. It cancels
 * the follow-ups on the conversation it answered, and on any other email to the same company,
 * because a reply from them is a reply to all of it.
 */
export async function cancelForReply(
  db: Db,
  args: { userId: string; outreachId: string | null; companyId: string | null },
): Promise<number> {
  const { userId } = args;
  const filters: Prisma.FollowUpWhereInput[] = [];
  if (args.outreachId) filters.push({ outreachId: args.outreachId });
  if (args.companyId) filters.push({ outreach: { companyId: args.companyId } });
  if (filters.length === 0) return 0;
  return cancelFollowUps(db, { userId, OR: filters }, 'REPLIED');
}

/** Stops contacting an address, and cancels every follow-up that was waiting to go to it. */
export async function stopContacting(
  db: Db,
  args: { userId: string; email: string; contactId: string | null; reason?: string },
): Promise<{ id: string; cancelled: number }> {
  const email = args.email.trim().toLowerCase();
  const row = await db.stopContact.upsert({
    where: { userId_email: { userId: args.userId, email } },
    create: {
      userId: args.userId,
      email,
      contactId: args.contactId,
      reason: args.reason ?? null,
    },
    update: { contactId: args.contactId, reason: args.reason ?? null },
    select: { id: true },
  });
  const cancelled = await cancelFollowUps(
    db,
    {
      userId: args.userId,
      OR: [
        ...(args.contactId ? [{ contactId: args.contactId }] : []),
        { outreach: { contact: { email } } },
      ],
    },
    'STOPPED',
  );
  return { id: row.id, cancelled };
}

export interface SweepResult {
  /** Drafts written for follow-ups that came due. */
  prepared: number;
  /** Follow-ups that came due and were stopped instead, with nothing written. */
  cancelled: number;
}

/**
 * Finds follow-ups that have come due and, for each, either cancels it (they replied, the
 * contact was stopped, the cap is reached, the application is over, follow-ups were switched
 * off) or writes the draft email for the student to review and tells them it is ready.
 *
 * Safe to run twice at once: a draft is only attached to a follow-up that has none, and the
 * link is unique, so a second run finds nothing to do (NFR-004).
 */
export async function prepareDueFollowUps(
  db: PrismaClient,
  now: Date = new Date(),
  limit = 50,
  /**
   * Limit it to one student, or to one follow-up of theirs, which is then prepared now whether
   * or not it is due yet ("Write it now").
   */
  only?: { userId: string; followUpId?: string },
): Promise<SweepResult> {
  const due = await db.followUp.findMany({
    where: only?.followUpId
      ? { id: only.followUpId, userId: only.userId, status: 'SCHEDULED', followUpOutreachId: null }
      : {
          status: 'SCHEDULED',
          followUpOutreachId: null,
          scheduledAt: { lte: now },
          ...(only ? { userId: only.userId } : {}),
        },
    orderBy: { scheduledAt: 'asc' },
    take: limit,
    include: {
      outreach: {
        select: {
          id: true,
          status: true,
          subject: true,
          companyId: true,
          opportunityId: true,
          applicationId: true,
          providerThreadId: true,
          contact: { select: { id: true, name: true, email: true } },
          company: { select: { name: true } },
        },
      },
    },
  });

  const result: SweepResult = { prepared: 0, cancelled: 0 };
  for (const f of due) {
    const { userId, outreach } = f;
    const stop = async (reason: string): Promise<void> => {
      await cancelFollowUps(db, { id: f.id }, reason);
      result.cancelled += 1;
    };

    const profile = await db.studentProfile.findUnique({
      where: { userId },
      select: { followUpsEnabled: true },
    });
    if (profile && !profile.followUpsEnabled) {
      await stop('OFF');
      continue;
    }
    if (await isStopped(db, userId, outreach.contact?.email ?? null)) {
      await stop('STOPPED');
      continue;
    }
    const replied =
      outreach.status === 'REPLIED' ||
      (await db.emailMessage.count({
        where: {
          userId,
          direction: 'INBOUND',
          OR: [
            { outreachId: outreach.id },
            ...(outreach.providerThreadId ? [{ providerThreadId: outreach.providerThreadId }] : []),
          ],
        },
      })) > 0;
    if (replied) {
      await stop('REPLIED');
      continue;
    }
    if (
      f.sequenceNumber > FOLLOW_UP_CAP ||
      (await followUpsSentTo(db, userId, f.contactId)) >= FOLLOW_UP_CAP
    ) {
      await stop('CAP');
      continue;
    }
    if (outreach.applicationId) {
      const application = await db.application.findFirst({
        where: { id: outreach.applicationId, userId },
        select: { stage: true, isArchived: true },
      });
      if (application && (isTerminal(application.stage) || application.isArchived)) {
        await stop('FINISHED');
        continue;
      }
    }

    const loaded = await loadDraftSource(db, userId, {
      opportunityId: outreach.opportunityId,
      companyId: outreach.companyId,
      contactId: outreach.contact?.id ?? null,
    });
    if (!loaded.ok) continue;
    const context = buildDraftContext(loaded.source);
    // The body is built from the same facts the checks read. The subject comes from the first
    // email, which the student may have written freely, so a word in it the checks do not know
    // is not allowed to hold the follow-up back: it falls back to a plain subject instead.
    let draft = templateFollowUp(context, {
      sequence: f.sequenceNumber,
      originalSubject: outreach.subject,
    });
    if (blocking(checkDraft(draft, context, draft.usedFacts)).length > 0) {
      draft = templateFollowUp(context, { sequence: f.sequenceNumber, originalSubject: null });
    }
    // If even that is refused (a profile change), the follow-up waits rather than putting a
    // draft out that would not pass.
    if (blocking(checkDraft(draft, context, draft.usedFacts)).length > 0) continue;

    try {
      await db.$transaction(async (tx) => {
        const created = await tx.outreach.create({
          data: {
            userId,
            status: 'DRAFT',
            subject: draft.subject,
            companyId: outreach.companyId,
            opportunityId: outreach.opportunityId,
            applicationId: outreach.applicationId,
            contactId: outreach.contact?.id ?? null,
            followUpOfId: outreach.id,
            drafts: {
              create: {
                userId,
                version: 1,
                subject: draft.subject,
                body: draft.body,
                isAiGenerated: false,
                modelVersion: FOLLOW_UP_DRAFT_VERSION,
                groundingRefs: draft.usedFacts,
              },
            },
          },
          select: { id: true },
        });
        const claimed = await tx.followUp.updateMany({
          where: { id: f.id, status: 'SCHEDULED', followUpOutreachId: null },
          data: {
            followUpOutreachId: created.id,
            draftSubject: draft.subject,
            draftBody: draft.body,
          },
        });
        // Someone else prepared it first: undo, so there is exactly one draft.
        if (claimed.count === 0) throw new Error('already prepared');
        await tx.notification.create({
          data: {
            userId,
            title: 'A follow-up is ready to review',
            body: `Your follow-up to ${outreach.contact?.name ?? 'the team'} at ${outreach.company?.name ?? 'the company'} is due. Read it and send it if you still want to.`,
            href: `/off-campus/outreach/${created.id}`,
          },
        });
      });
      result.prepared += 1;
    } catch (error) {
      // Prepared by another run at the same moment: nothing to do. Anything else is real.
      if (!(error instanceof Error) || error.message !== 'already prepared') throw error;
    }
  }
  return result;
}
