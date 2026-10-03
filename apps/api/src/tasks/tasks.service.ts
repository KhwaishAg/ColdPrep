import { Injectable } from '@nestjs/common';
import type { QuickTaskInput } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';

/**
 * Tasks (FR-051). Step 1.4 needs quick-add; the Today page, the weekly board,
 * drag ordering and study sessions arrive in 2.3 and extend this.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
  ) {}

  async create(userId: string, input: QuickTaskInput) {
    if (input.applicationId) {
      await this.ownership.assertOwned(
        'application',
        input.applicationId,
        userId,
        'That application',
      );
    }
    if (input.companyId) {
      await this.ownership.assertOwned('company', input.companyId, userId, 'That company');
    }

    return this.prisma.task.create({
      data: {
        userId,
        title: input.title,
        category: input.category,
        priority: input.priority,
        estimateMinutes: input.estimateMinutes ?? null,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        applicationId: input.applicationId ?? null,
        companyId: input.companyId ?? null,
      },
    });
  }

  list(userId: string) {
    return this.prisma.task.findMany({
      where: { userId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 100,
    });
  }
}
