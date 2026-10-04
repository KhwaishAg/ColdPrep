import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** The top-bar notifications (UI §8, FR-045). Every query carries the owner (NFR-007). */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, limit = 30) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit, 100),
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unreadCount };
  }

  /** Marks some, or all, as read. Another student's ids are simply not matched. */
  async markRead(userId: string, input: { ids?: string[]; all?: boolean }) {
    const result = await this.prisma.notification.updateMany({
      where: {
        userId,
        readAt: null,
        ...(input.all ? {} : { id: { in: input.ids ?? [] } }),
      },
      data: { readAt: new Date() },
    });
    return {
      marked: result.count,
      unreadCount: await this.prisma.notification.count({ where: { userId, readAt: null } }),
    };
  }
}
