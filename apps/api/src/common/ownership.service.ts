import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ForbiddenError } from './errors';

/**
 * NFR-007: server-side authorisation on every user-owned resource.
 *
 * Every model in the schema that belongs to a student carries `userId`, which
 * makes the check uniform: load by id *and* owner, in one query, and treat a
 * miss the same whether the row is absent or someone else's.
 *
 * Two ways to use it. `scope(userId)` returns the `where` fragment that every
 * list and update query starts from — the default way, because filtering in the
 * query cannot be forgotten the way a follow-up check can. `assertOwned` is for
 * the cases where the row has already been fetched or the id arrives from a
 * nested route.
 */
@Injectable()
export class OwnershipService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The owner filter. Spread into a `where` clause:
   * `prisma.application.findMany({ where: { ...ownership.scope(userId), stage } })`
   */
  scope(userId: string): { userId: string } {
    return { userId };
  }

  /**
   * Confirms a row exists and belongs to this user.
   *
   * Throws `ForbiddenError`, which the exception filter renders as a 404: a 403
   * would confirm the row exists, which is itself a disclosure.
   */
  async assertOwned(model: OwnedModel, id: string, userId: string, label = 'That'): Promise<void> {
    const delegate = this.prisma[model] as unknown as {
      findFirst(args: {
        where: { id: string; userId: string };
        select: { id: true };
      }): Promise<{ id: string } | null>;
    };

    const found = await delegate.findFirst({ where: { id, userId }, select: { id: true } });
    if (!found) throw new ForbiddenError(label);
  }

  /** Confirms every id in the list belongs to this user, in one query. */
  async assertAllOwned(
    model: OwnedModel,
    ids: string[],
    userId: string,
    label = 'That',
  ): Promise<void> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return;

    const delegate = this.prisma[model] as unknown as {
      count(args: { where: { id: { in: string[] }; userId: string } }): Promise<number>;
    };

    const count = await delegate.count({ where: { id: { in: unique }, userId } });
    if (count !== unique.length) throw new ForbiddenError(label);
  }
}

/**
 * Every Prisma model with a `userId` column. Listed explicitly so adding an
 * owned model without wiring up its ownership check is a type error rather
 * than a silent hole.
 */
export type OwnedModel =
  | 'application'
  | 'applicationEvent'
  | 'applicationNote'
  | 'aIJob'
  | 'assessmentRecord'
  | 'auditEvent'
  | 'board'
  | 'calendarEvent'
  | 'campusDrive'
  | 'campusEvent'
  | 'company'
  | 'companySnapshot'
  | 'connectedAccount'
  | 'contact'
  | 'education'
  | 'emailDraft'
  | 'emailMessage'
  | 'experience'
  | 'fitAssessment'
  | 'followUp'
  | 'jobRecord'
  | 'lesson'
  | 'metricSnapshot'
  | 'notification'
  | 'opportunity'
  | 'outreach'
  | 'preparationPlan'
  | 'profileChange'
  | 'project'
  | 'question'
  | 'reminder'
  | 'replySuggestion'
  | 'resume'
  | 'sourceReference'
  | 'stopContact'
  | 'studentSkill'
  | 'studySession'
  | 'targetRole'
  | 'task'
  | 'taskLabel'
  | 'topicProgress'
  | 'weakness';
