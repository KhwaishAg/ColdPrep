import type { PrismaClient } from '@coldprep/db';
import { reminderBody } from '@coldprep/shared';

/**
 * Delivers reminders that have come due (FR-045).
 *
 * Idempotent by construction. A reminder is *claimed* — moved from SCHEDULED to
 * SENT — in the same transaction that writes its notification, and only the
 * attempt whose update actually changed a row goes on to write it. Two workers,
 * or a retry after a crash, therefore cannot notify twice, and a crash between
 * the two writes rolls both back so the reminder is picked up again.
 *
 * What it will not do: remind someone about something that has already begun
 * (the reminder is cancelled), or deliver at all when the student has turned
 * reminders off (they are dismissed, not lost).
 */
export interface DeliveryResult {
  readonly delivered: number;
  readonly skipped: number;
}

export async function deliverDueReminders(
  prisma: PrismaClient,
  now: Date = new Date(),
  batchSize = 200,
): Promise<DeliveryResult> {
  const due = await prisma.reminder.findMany({
    where: { status: 'SCHEDULED', channel: 'IN_APP', remindAt: { lte: now } },
    orderBy: { remindAt: 'asc' },
    take: batchSize,
    include: { calendarEvent: true },
  });

  let delivered = 0;
  let skipped = 0;

  for (const reminder of due) {
    const event = reminder.calendarEvent;

    // The event was deleted (cascade normally removes the reminder first) or has begun.
    if (!event || event.startsAt.getTime() <= now.getTime()) {
      await prisma.reminder.updateMany({
        where: { id: reminder.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED' },
      });
      skipped += 1;
      continue;
    }

    const profile = await prisma.studentProfile.findUnique({
      where: { userId: reminder.userId },
      select: { remindersEnabled: true },
    });
    if (profile && !profile.remindersEnabled) {
      await prisma.reminder.updateMany({
        where: { id: reminder.id, status: 'SCHEDULED' },
        data: { status: 'DISMISSED' },
      });
      skipped += 1;
      continue;
    }

    const sent = await prisma.$transaction(async (tx) => {
      const claim = await tx.reminder.updateMany({
        where: { id: reminder.id, status: 'SCHEDULED' },
        data: { status: 'SENT', sentAt: now },
      });
      if (claim.count === 0) return false;
      await tx.notification.create({
        data: {
          userId: reminder.userId,
          title: event.title,
          body: reminder.message ?? reminderBody(event.startsAt, now, event.timezone),
          href: '/calendar',
          category: event.category,
        },
      });
      return true;
    });

    if (sent) delivered += 1;
  }

  return { delivered, skipped };
}
