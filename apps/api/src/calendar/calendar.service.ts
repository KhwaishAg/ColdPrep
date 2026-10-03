import { Injectable } from '@nestjs/common';
import type { QuickEventInput } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { ValidationError } from '../common/errors';

/**
 * Calendar events (FR-012, SRS §6.3).
 *
 * Step 1.4 needs only quick-add and the upcoming list; the month/week/agenda
 * views, reminders and provider sync arrive in 2.2 and build on this. ColdPrep
 * stays the system of record, so every event here is `LOCAL_ONLY` until a
 * provider mirror exists.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
  ) {}

  async create(userId: string, input: QuickEventInput) {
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

    return this.prisma.calendarEvent.create({
      data: {
        userId,
        title: input.title,
        category: input.category,
        startsAt,
        endsAt,
        location: input.location ?? null,
        meetingUrl: input.meetingUrl ?? null,
        applicationId: input.applicationId ?? null,
      },
    });
  }

  /** Events from now on, soonest first, with the company they belong to (UI §11). */
  upcoming(userId: string, limit = 20) {
    return this.prisma.calendarEvent.findMany({
      where: { userId, startsAt: { gte: new Date() } },
      orderBy: { startsAt: 'asc' },
      take: Math.min(limit, 100),
      include: {
        application: {
          select: {
            id: true,
            opportunity: {
              select: { title: true, company: { select: { id: true, name: true, logoUrl: true } } },
            },
          },
        },
      },
    });
  }
}
