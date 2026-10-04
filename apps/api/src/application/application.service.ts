import { Injectable } from '@nestjs/common';
import { Prisma } from '@coldprep/db';
import {
  planStageChange,
  type ApplicationListQuery,
  type ChangeStageInput,
  type CreateApplicationInput,
  type NoteInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { AuditService } from '../audit/audit.service';
import { DomainError, NotFoundError, ValidationError } from '../common/errors';

const LIST_INCLUDE = {
  opportunity: {
    select: {
      id: true,
      title: true,
      type: true,
      location: true,
      company: { select: { id: true, name: true, logoUrl: true, domain: true } },
      // The latest fit, for cards and rows (UI 18). The reasons live on the role (UI 19).
      fitAssessments: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, score: true, band: true, createdAt: true },
      },
    },
  },
} satisfies Prisma.ApplicationInclude;

/**
 * Applications and their history (FR-015, NFR-015, SRS §3.6).
 *
 * The rule everything here serves: **status is event-backed.** Every stage change
 * writes an `ApplicationEvent` in the same transaction as the cached
 * `Application.stage`, so the two cannot disagree, and a correction adds an
 * event that supersedes an earlier one — nothing is ever updated or deleted.
 */
@Injectable()
export class ApplicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly audit: AuditService,
  ) {}

  list(userId: string, query: ApplicationListQuery) {
    return this.prisma.application.findMany({
      where: {
        userId,
        ...(query.includeArchived ? {} : { isArchived: false }),
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.stage ? { stage: query.stage } : {}),
        ...(query.search
          ? {
              opportunity: {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' as const } },
                  { company: { name: { contains: query.search, mode: 'insensitive' as const } } },
                ],
              },
            }
          : {}),
      },
      orderBy: { lastActivityAt: 'desc' },
      include: LIST_INCLUDE,
    });
  }

  async get(userId: string, id: string) {
    const application = await this.prisma.application.findFirst({
      where: { id, userId },
      include: {
        ...LIST_INCLUDE,
        events: { orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }] },
        applicationNotes: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!application) throw new NotFoundError('That application');
    return application;
  }

  async create(userId: string, input: CreateApplicationInput) {
    await this.ownership.assertOwned(
      'opportunity',
      input.opportunityId,
      userId,
      'That opportunity',
    );

    const existing = await this.prisma.application.findFirst({
      where: { userId, opportunityId: input.opportunityId },
      select: { id: true },
    });
    if (existing) {
      throw new DomainError(
        'ALREADY_EXISTS',
        'You already have an application for that role.',
        409,
        {
          existingId: [existing.id],
        },
      );
    }

    const plan = planStageChange('DISCOVERED', input.stage);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const application = await tx.application.create({
        data: {
          userId,
          opportunityId: input.opportunityId,
          channel: input.channel,
          stage: input.stage,
          outcome: plan.outcome,
          notes: input.notes ?? null,
          appliedAt: input.stage === 'APPLIED' || input.stage === 'CONTACTED' ? now : null,
        },
      });

      await tx.applicationEvent.create({
        data: {
          userId,
          applicationId: application.id,
          type: 'CREATED',
          toStage: input.stage,
          summary: 'Added to your pipeline',
        },
      });
      return application;
    });
  }

  /**
   * Moves an application (FR-015).
   *
   * A forward move or an exit is a `STAGE_CHANGED` event. Anything backward, or
   * out of a terminal stage, is a *correction*: it requires the caller to say
   * so, points at the event it supersedes, and leaves that event in place.
   */
  async changeStage(userId: string, id: string, input: ChangeStageInput) {
    const application = await this.prisma.application.findFirst({ where: { id, userId } });
    if (!application) throw new NotFoundError('That application');

    const plan = planStageChange(application.stage, input.toStage);
    if (plan.eventType === null) {
      throw new ValidationError('It is already at that stage.');
    }

    if (plan.kind === 'CORRECTION' && !input.confirmCorrection) {
      // Never silently rewrite history: the caller has to mean it.
      throw new DomainError(
        'CORRECTION_REQUIRED',
        'That moves it backwards, so it will be recorded as a correction. Confirm to continue.',
        409,
      );
    }

    const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
    const fromStage = application.stage;

    const updated = await this.prisma.$transaction(async (tx) => {
      // The event a correction supersedes: the newest stage event still in force.
      let corrects: string | null = null;
      if (plan.kind === 'CORRECTION') {
        // The event that put it where it is now (the stage being corrected), not merely the
        // newest by date: events can be backdated, and the application's own "added" event is
        // stamped with the moment it was created, so by date it can look newest of all.
        const target =
          (await tx.applicationEvent.findFirst({
            where: { applicationId: id, userId, toStage: fromStage, correctedBy: null },
            orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
            select: { id: true },
          })) ??
          (await tx.applicationEvent.findFirst({
            where: { applicationId: id, userId, toStage: { not: null }, correctedBy: null },
            orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
            select: { id: true },
          }));
        corrects = target?.id ?? null;
      }

      await tx.applicationEvent.create({
        data: {
          userId,
          applicationId: id,
          type: plan.eventType!,
          fromStage,
          toStage: input.toStage,
          summary: input.note ?? summarise(plan.eventType!, fromStage, input.toStage),
          occurredAt,
          correctsEventId: corrects,
        },
      });

      return tx.application.update({
        where: { id },
        data: {
          stage: input.toStage,
          outcome: plan.outcome,
          lastActivityAt: new Date(),
          ...(application.appliedAt === null &&
          (input.toStage === 'APPLIED' || input.toStage === 'CONTACTED')
            ? { appliedAt: occurredAt }
            : {}),
        },
      });
    });

    // SRS §8.2: a major status change is audited. Never fails the change itself.
    await this.audit.record({
      userId,
      action: 'APPLICATION_STAGE_CHANGED',
      entityType: 'Application',
      entityId: id,
      metadata: { from: fromStage, to: input.toStage, kind: plan.kind },
    });

    return updated;
  }

  async addNote(userId: string, id: string, input: NoteInput) {
    await this.ownership.assertOwned('application', id, userId, 'That application');
    return this.prisma.$transaction(async (tx) => {
      const note = await tx.applicationNote.create({
        data: { userId, applicationId: id, body: input.body },
      });
      await tx.applicationEvent.create({
        data: { userId, applicationId: id, type: 'NOTE_ADDED', summary: 'Added a note' },
      });
      await tx.application.update({ where: { id }, data: { lastActivityAt: new Date() } });
      return note;
    });
  }

  async setArchived(userId: string, id: string, isArchived: boolean) {
    await this.ownership.assertOwned('application', id, userId, 'That application');
    return this.prisma.application.update({ where: { id }, data: { isArchived } });
  }
}

function summarise(type: 'STAGE_CHANGED' | 'STAGE_CORRECTED', from: string, to: string): string {
  const label = (s: string) => s.toLowerCase().replace(/_/g, ' ');
  return type === 'STAGE_CORRECTED'
    ? `Corrected from ${label(from)} to ${label(to)}`
    : `Moved from ${label(from)} to ${label(to)}`;
}
