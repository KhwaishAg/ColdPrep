import { Injectable } from '@nestjs/common';
import type { CalendarEvent, Prisma } from '@coldprep/db';
import {
  DEFAULT_REMINDER_OFFSETS,
  QUEUE_NAMES,
  normaliseOffsets,
  planReminders,
  remindAtFor,
  type CalendarEventInput,
  type CalendarPreferencesInput,
  type CalendarRangeQuery,
  type SyncRequest,
  type UpdateCalendarEventInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { JobsService } from '../jobs/jobs.service';
import { NotConfiguredError, NotFoundError, ValidationError } from '../common/errors';

const EVENT_INCLUDE = {
  reminders: { orderBy: { remindAt: 'asc' } },
  application: {
    select: {
      id: true,
      opportunity: {
        select: { title: true, company: { select: { id: true, name: true, logoUrl: true } } },
      },
    },
  },
} satisfies Prisma.CalendarEventInclude;

/**
 * Calendar events, reminders and the push to a connected calendar (FR-044,
 * FR-045, SRS §6.3).
 *
 * ColdPrep is the system of record. An event is written here first, and mirrored
 * to Google or Microsoft by a queued job afterwards, so a provider that is down,
 * slow or revoked can never lose or corrupt an event (SRS §7): it only changes the
 * event's `syncStatus` and says why.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly jobs: JobsService,
  ) {}

  // ---- events --------------------------------------------------------------

  async create(userId: string, input: CalendarEventInput) {
    if (input.applicationId) {
      await this.ownership.assertOwned(
        'application',
        input.applicationId,
        userId,
        'That application',
      );
    }
    const startsAt = new Date(input.startsAt);
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= startsAt) {
      throw new ValidationError('It has to end after it starts.');
    }

    const event = await this.prisma.calendarEvent.create({
      data: {
        userId,
        title: input.title,
        category: input.category,
        startsAt,
        endsAt,
        isAllDay: input.isAllDay ?? false,
        location: input.location ?? null,
        meetingUrl: input.meetingUrl ?? null,
        description: input.description ?? null,
        applicationId: input.applicationId ?? null,
      },
    });

    await this.afterCreate(userId, event.id, input.reminderOffsets);
    return this.get(userId, event.id);
  }

  /** The window the Month, Week and Agenda views draw. Includes events that span into it. */
  range(userId: string, query: CalendarRangeQuery) {
    const from = new Date(query.from);
    const to = new Date(query.to);
    return this.prisma.calendarEvent.findMany({
      where: {
        userId,
        startsAt: { lt: to },
        OR: [{ endsAt: { gte: from } }, { endsAt: null, startsAt: { gte: from } }],
      },
      orderBy: { startsAt: 'asc' },
      take: 500,
      include: EVENT_INCLUDE,
    });
  }

  async get(userId: string, id: string) {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id, userId },
      include: EVENT_INCLUDE,
    });
    if (!event) throw new NotFoundError('That event');
    return event;
  }

  async update(userId: string, id: string, input: UpdateCalendarEventInput) {
    const before = await this.prisma.calendarEvent.findFirst({ where: { id, userId } });
    if (!before) throw new NotFoundError('That event');

    const startsAt = input.startsAt ? new Date(input.startsAt) : before.startsAt;
    const endsAt =
      input.endsAt === undefined ? before.endsAt : input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= startsAt) {
      throw new ValidationError('It has to end after it starts.');
    }

    await this.prisma.calendarEvent.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.isAllDay !== undefined ? { isAllDay: input.isAllDay } : {}),
        ...(input.location !== undefined ? { location: input.location || null } : {}),
        ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl || null } : {}),
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        startsAt,
        endsAt,
      },
    });

    if (input.reminderOffsets) {
      await this.replaceReminders(userId, id, startsAt, input.reminderOffsets);
    } else {
      await this.rescheduleReminders(userId, id, startsAt);
    }
    await this.pushIfLinked(userId, id);
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    const event = await this.prisma.calendarEvent.findFirst({ where: { id, userId } });
    if (!event) throw new NotFoundError('That event');
    // Reminders go with it (cascade). The local delete is what matters; removing the
    // provider copy is best-effort and queued, so a provider outage cannot block it.
    await this.prisma.calendarEvent.delete({ where: { id } });
    await this.purge(userId, [event]);
  }

  /** Events from now on, soonest first, with the company they belong to (UI §11). */
  upcoming(userId: string, limit = 20) {
    return this.prisma.calendarEvent.findMany({
      where: { userId, startsAt: { gte: new Date() } },
      orderBy: { startsAt: 'asc' },
      take: Math.min(limit, 100),
      // The same shape as a calendar window, so an event opened from here can be edited
      // without losing its reminders.
      include: EVENT_INCLUDE,
    });
  }

  // ---- hooks other domains call after they write an event ------------------

  /**
   * Applies reminders and, if the student mirrors everything, queues the push.
   * Called by anything that creates a `CalendarEvent`, so a drive's OA gets the
   * same treatment as one added on the calendar page.
   */
  async afterCreate(userId: string, calendarEventId: string, offsets?: number[]): Promise<void> {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id: calendarEventId, userId },
    });
    if (!event) return;

    const chosen = offsets ?? (await this.defaultOffsets(userId));
    await this.replaceReminders(userId, event.id, event.startsAt, chosen);

    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { calendarAutoSync: true },
    });
    if (profile?.calendarAutoSync) {
      const account = await this.findAccount(userId);
      if (account) await this.enqueueUpsert(userId, event.id, account.id);
    }
  }

  /** After a campus event moves: reschedule its reminders and update the provider copy. */
  async afterChange(userId: string, calendarEventIds: string[]): Promise<void> {
    for (const id of calendarEventIds) {
      const event = await this.prisma.calendarEvent.findFirst({ where: { id, userId } });
      if (!event) continue;
      await this.rescheduleReminders(userId, id, event.startsAt);
      await this.pushIfLinked(userId, id);
    }
  }

  /** Queues removal of provider copies for events that have just been deleted locally. */
  async purge(
    userId: string,
    events: Pick<CalendarEvent, 'connectedAccountId' | 'providerEventId'>[],
  ): Promise<void> {
    for (const event of events) {
      if (!event.connectedAccountId || !event.providerEventId) continue;
      try {
        await this.jobs.enqueue({
          queue: QUEUE_NAMES.calendarSync,
          name: 'delete',
          userId,
          data: {
            op: 'delete',
            connectedAccountId: event.connectedAccountId,
            providerEventId: event.providerEventId,
          },
          progressMessage: 'Removing it from your calendar...',
        });
      } catch {
        // The local delete already happened; a stray provider copy is the lesser harm.
      }
    }
  }

  // ---- sync ----------------------------------------------------------------

  /**
   * "Add to calendar": pushes one event, or every upcoming event of an
   * application, to the connected calendar. Returns immediately with the number
   * queued (NFR-002); each event's `syncStatus` says how it went.
   */
  async sync(userId: string, request: SyncRequest) {
    const account = await this.findAccount(userId);
    if (!account) throw new NotConfiguredError('A calendar');

    let events: { id: string }[];
    if (request.eventId) {
      const one = await this.prisma.calendarEvent.findFirst({
        where: { id: request.eventId, userId },
        select: { id: true },
      });
      if (!one) throw new NotFoundError('That event');
      events = [one];
    } else {
      await this.ownership.assertOwned(
        'application',
        request.applicationId as string,
        userId,
        'That application',
      );
      events = await this.prisma.calendarEvent.findMany({
        where: { userId, applicationId: request.applicationId, startsAt: { gte: new Date() } },
        select: { id: true },
        orderBy: { startsAt: 'asc' },
      });
    }

    let queued = 0;
    for (const { id } of events) {
      if (await this.enqueueUpsert(userId, id, account.id)) queued += 1;
    }
    return { queued, total: events.length, provider: account.provider };
  }

  // ---- preferences ---------------------------------------------------------

  async preferences(userId: string) {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId } });
    return {
      calendarAccountId: profile?.calendarAccountId ?? null,
      calendarAutoSync: profile?.calendarAutoSync ?? false,
      defaultReminderOffsets: profile?.defaultReminderOffsets ?? [...DEFAULT_REMINDER_OFFSETS],
      remindersEnabled: profile?.remindersEnabled ?? true,
    };
  }

  async updatePreferences(userId: string, input: CalendarPreferencesInput) {
    if (input.calendarAccountId) {
      const account = await this.prisma.connectedAccount.findFirst({
        where: { id: input.calendarAccountId, userId, status: 'CONNECTED' },
      });
      if (!account || !account.capabilities.includes('CALENDAR')) {
        throw new ValidationError('That account is not connected for calendars.');
      }
    }
    const data = {
      ...(input.calendarAccountId !== undefined
        ? { calendarAccountId: input.calendarAccountId }
        : {}),
      ...(input.calendarAutoSync !== undefined ? { calendarAutoSync: input.calendarAutoSync } : {}),
      ...(input.defaultReminderOffsets !== undefined
        ? { defaultReminderOffsets: normaliseOffsets(input.defaultReminderOffsets) }
        : {}),
      ...(input.remindersEnabled !== undefined ? { remindersEnabled: input.remindersEnabled } : {}),
    };
    await this.prisma.studentProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.preferences(userId);
  }

  // ---- internals -----------------------------------------------------------

  private async defaultOffsets(userId: string): Promise<number[]> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { defaultReminderOffsets: true },
    });
    return profile?.defaultReminderOffsets ?? [...DEFAULT_REMINDER_OFFSETS];
  }

  /** The connected account events are pushed to: the chosen one, else any usable one. */
  private async findAccount(userId: string) {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { calendarAccountId: true },
    });
    const usable = {
      userId,
      status: 'CONNECTED' as const,
      capabilities: { has: 'CALENDAR' as const },
    };
    if (profile?.calendarAccountId) {
      const chosen = await this.prisma.connectedAccount.findFirst({
        where: { ...usable, id: profile.calendarAccountId },
      });
      if (chosen) return chosen;
    }
    return this.prisma.connectedAccount.findFirst({
      where: usable,
      orderBy: { connectedAt: 'asc' },
    });
  }

  /** Marks the event as pending and queues the push. False if it could not be queued. */
  private async enqueueUpsert(
    userId: string,
    eventId: string,
    accountId: string,
  ): Promise<boolean> {
    await this.prisma.calendarEvent.updateMany({
      where: { id: eventId, userId },
      data: { connectedAccountId: accountId, syncStatus: 'PENDING', syncError: null },
    });
    try {
      await this.jobs.enqueue({
        queue: QUEUE_NAMES.calendarSync,
        name: 'upsert',
        userId,
        data: { op: 'upsert', calendarEventId: eventId },
        progressMessage: 'Adding it to your calendar...',
      });
      return true;
    } catch {
      // Local data is untouched; the event just says the push did not start.
      await this.prisma.calendarEvent.updateMany({
        where: { id: eventId, userId },
        data: {
          syncStatus: 'FAILED',
          syncError: 'ColdPrep could not start the sync just now. Try again.',
        },
      });
      return false;
    }
  }

  /** An event already on a provider calendar is kept in step when it changes here. */
  private async pushIfLinked(userId: string, eventId: string): Promise<void> {
    const event = await this.prisma.calendarEvent.findFirst({ where: { id: eventId, userId } });
    if (!event?.providerEventId || !event.connectedAccountId) return;
    const account = await this.prisma.connectedAccount.findFirst({
      where: { id: event.connectedAccountId, userId, status: 'CONNECTED' },
    });
    if (account) await this.enqueueUpsert(userId, eventId, account.id);
  }

  /** Replaces the student-chosen reminders of an event, leaving delivered ones as history. */
  private async replaceReminders(
    userId: string,
    eventId: string,
    startsAt: Date,
    offsets: readonly number[],
  ): Promise<void> {
    const planned = planReminders(startsAt, offsets);
    await this.prisma.$transaction([
      this.prisma.reminder.deleteMany({
        where: {
          calendarEventId: eventId,
          userId,
          status: 'SCHEDULED',
          offsetMinutes: { not: null },
        },
      }),
      this.prisma.reminder.createMany({
        data: planned.map((r) => ({
          userId,
          calendarEventId: eventId,
          remindAt: r.remindAt,
          offsetMinutes: r.offsetMinutes,
          channel: 'IN_APP' as const,
        })),
      }),
    ]);
  }

  /**
   * An event that moved: each pending reminder follows it, keeping its offset. One
   * whose time has now passed is cancelled rather than firing at once.
   */
  private async rescheduleReminders(
    userId: string,
    eventId: string,
    startsAt: Date,
  ): Promise<void> {
    const pending = await this.prisma.reminder.findMany({
      where: {
        calendarEventId: eventId,
        userId,
        status: 'SCHEDULED',
        offsetMinutes: { not: null },
      },
    });
    const now = Date.now();
    for (const reminder of pending) {
      const remindAt = remindAtFor(startsAt, reminder.offsetMinutes as number);
      await this.prisma.reminder.update({
        where: { id: reminder.id },
        data: remindAt.getTime() > now ? { remindAt } : { status: 'CANCELLED' },
      });
    }
  }
}
