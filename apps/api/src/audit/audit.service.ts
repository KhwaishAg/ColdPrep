import { Injectable } from '@nestjs/common';
import type { AuditAction } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { currentCorrelationId } from '../common/logging/correlation';
import { redactDeep } from '../common/logging/redact';

/**
 * SRS 8.2: an audit trail for sensitive actions — email send, connect,
 * disconnect, delete, major status changes.
 *
 * Append-only. Nothing updates or deletes an `AuditEvent` while the account
 * exists; a correction is a new row, the same discipline as ApplicationEvent
 * (NFR-015).
 *
 * Recording is never allowed to fail the action it describes. An audit write
 * that throws would turn a successful email send into an error response, and
 * the student would resend. So failures are logged and swallowed.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: {
    userId: string;
    action: AuditAction;
    entityType: string;
    entityId?: string;
    /** Context only — never tokens, passwords or email bodies (NFR-013). */
    metadata?: Record<string, unknown>;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    try {
      await this.prisma.auditEvent.create({
        data: {
          userId: entry.userId,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          metadata: redactDeep(entry.metadata ?? {}) as never,
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          correlationId: currentCorrelationId() ?? null,
        },
      });
    } catch (error) {
      // Deliberately not rethrown. See the note above.
      console.error('[audit] failed to record %s: %s', entry.action, (error as Error).message);
    }
  }

  /** The user's own audit trail, for Settings → Privacy. */
  async listForUser(userId: string, limit = 50) {
    return this.prisma.auditEvent.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 200),
    });
  }
}
