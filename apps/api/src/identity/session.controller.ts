import { Controller, Get, Query } from '@nestjs/common';
import type { AuditAction } from '@coldprep/shared';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user';

/**
 * What the web app needs to know about the signed-in student, and the audit
 * trail it is entitled to see (SRS §8.2, UI §30 Privacy).
 *
 * Better Auth owns sign-in and sign-out; this is the thin layer on top that
 * the product uses.
 */
@Controller('me')
export class SessionController {
  constructor(private readonly audit: AuditService) {}

  /**
   * The signed-in user. The web app calls this once on load; a 401 here is how
   * it knows to send someone to the sign-in screen.
   */
  @Get()
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  /**
   * SRS §8.2 keeps an audit trail of sensitive actions, and the student is the
   * person it is kept for — so they can read it. Scoped to their own rows.
   */
  @Get('activity')
  async activity(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ): Promise<
    {
      id: string;
      action: AuditAction;
      entityType: string;
      createdAt: Date;
      ipAddress: string | null;
    }[]
  > {
    const events = await this.audit.listForUser(user.id, Number(limit) || 50);

    // Only the fields the screen shows. The metadata column can carry context
    // that is fine to store and pointless to put on a page.
    return events.map((event) => ({
      id: event.id,
      action: event.action,
      entityType: event.entityType,
      createdAt: event.createdAt,
      ipAddress: event.ipAddress,
    }));
  }
}
