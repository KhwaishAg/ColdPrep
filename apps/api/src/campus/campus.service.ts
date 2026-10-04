import { Injectable } from '@nestjs/common';
import { Prisma } from '@coldprep/db';
import {
  CAMPUS_EVENT_LABELS,
  DEFAULT_PROCESS_STAGES,
  STAGE_OUTCOME_LABELS,
  applicationStageFor,
  calendarCategoryFor,
  countCampus,
  currentStageName,
  furthestStage,
  describeRule,
  evaluateEligibility,
  furthestRank,
  isManualRule,
  planStageChange,
  rankOf,
  ruleConfigOf,
  type ApplicationStage,
  type CampusEventInput,
  type CreateDriveInput,
  type DriveFacts,
  type DriveListQuery,
  type EligibilityProfile,
  type EligibilityResult,
  type EligibilityRuleInput,
  type ProcessStageInput,
  type RenameStageInput,
  type StageOutcomeInput,
  type UpdateCampusEventInput,
  type UpdateDriveInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ApplicationService } from '../application/application.service';
import { CalendarService } from '../calendar/calendar.service';
import { OwnershipService } from '../common/ownership.service';
import { DomainError, NotFoundError, ValidationError } from '../common/errors';

const DRIVE_INCLUDE = {
  company: { select: { id: true, name: true, logoUrl: true, domain: true, industry: true } },
  opportunity: {
    select: {
      id: true,
      title: true,
      type: true,
      location: true,
      ctcText: true,
      applications: {
        select: {
          id: true,
          stage: true,
          outcome: true,
          events: {
            select: {
              id: true,
              type: true,
              toStage: true,
              occurredAt: true,
              correctsEventId: true,
            },
          },
        },
      },
    },
  },
  eligibilityRules: { orderBy: { sortOrder: 'asc' } },
  processStages: { orderBy: { sortOrder: 'asc' } },
  campusEvents: { orderBy: { startsAt: 'asc' } },
} satisfies Prisma.CampusDriveInclude;

type DriveRow = Prisma.CampusDriveGetPayload<{ include: typeof DRIVE_INCLUDE }>;

const OFFER_STAGES: ApplicationStage[] = ['OFFER', 'ACCEPTED'];

/**
 * On-campus drives (FR-010 to FR-015).
 *
 * A drive is the campus view of an opportunity: creating one also creates the
 * company (or reuses it), the opportunity and an `ON_CAMPUS` application, so the
 * CRM, the funnel and this screen all describe the same record. Application
 * status stays event-backed (NFR-015): a result recorded here moves the
 * application only through `ApplicationService.changeStage`, and changing a
 * result that was already recorded is a confirmed correction that adds history
 * rather than overwriting it (FR-015).
 *
 * Eligibility is evaluated live against the current profile on every read, so
 * it can never be stale. A snapshot is stored when it is checked explicitly or
 * when the rules change (`EligibilityCheck`).
 */
@Injectable()
export class CampusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly audit: AuditService,
    private readonly applications: ApplicationService,
    private readonly calendar: CalendarService,
  ) {}

  // ---- reads ---------------------------------------------------------------

  async list(userId: string, query: DriveListQuery) {
    const [drives, profile, offerIds] = await Promise.all([
      this.prisma.campusDrive.findMany({ where: { userId }, include: DRIVE_INCLUDE }),
      this.eligibilityProfile(userId),
      this.offerApplicationIds(userId),
    ]);

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setUTCHours(0, 0, 0, 0);

    const items = drives.map((drive) => this.present(drive, profile, offerIds, now));
    const filtered =
      query.scope === 'all'
        ? items
        : items.filter((item) => {
            const stage = item.application?.stage;
            if (stage === 'REJECTED' || stage === 'WITHDRAWN' || stage === 'ACCEPTED') return false;
            if (item.nextEvent) return true;
            return !item.driveDate || item.driveDate >= startOfToday;
          });

    // Soonest first; a drive with no date yet goes last rather than first.
    return filtered.sort((a, b) => {
      const da = (a.nextEvent?.startsAt ?? a.driveDate)?.getTime() ?? Number.POSITIVE_INFINITY;
      const db = (b.nextEvent?.startsAt ?? b.driveDate)?.getTime() ?? Number.POSITIVE_INFINITY;
      return da - db;
    });
  }

  async get(userId: string, id: string) {
    const drive = await this.loadDrive(userId, id);
    const [profile, offerIds] = await Promise.all([
      this.eligibilityProfile(userId),
      this.offerApplicationIds(userId),
    ]);
    const presented = this.present(drive, profile, offerIds, new Date());

    const applicationId = presented.application?.id;
    const history = applicationId
      ? await this.prisma.applicationEvent.findMany({
          where: { userId, applicationId },
          orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
          take: 60,
          select: {
            id: true,
            type: true,
            fromStage: true,
            toStage: true,
            summary: true,
            occurredAt: true,
            createdAt: true,
            correctsEventId: true,
          },
        })
      : [];

    return {
      ...presented,
      noticeText: drive.noticeText,
      noticeUrl: drive.noticeUrl,
      bondText: drive.bondText,
      reference: drive.reference,
      registrationOpensAt: drive.registrationOpensAt,
      registrationClosesAt: drive.registrationClosesAt,
      registeredAt: drive.registeredAt,
      events: drive.campusEvents,
      stages: drive.processStages,
      rules: drive.eligibilityRules,
      history,
    };
  }

  /** FR-014. Derived from stage results, events and the application's event history. */
  async summary(userId: string) {
    const drives = await this.prisma.campusDrive.findMany({
      where: { userId },
      include: DRIVE_INCLUDE,
    });
    const facts: DriveFacts[] = drives.map((drive) => {
      const events = (drive.opportunity.applications[0]?.events ?? []).map((e) => ({
        id: e.id,
        type: e.type,
        toStage: e.toStage,
        occurredAt: e.occurredAt,
        correctsEventId: e.correctsEventId,
      }));
      const reached = furthestRank(events);
      return {
        stages: drive.processStages.map((s) => ({ kind: s.kind, outcome: s.outcome })),
        events: drive.campusEvents.map((e) => ({ type: e.type, attendance: e.attendance })),
        reachedInterview: reached >= (rankOf('TECHNICAL_INTERVIEW') ?? Infinity),
        reachedOffer: reached >= (rankOf('OFFER') ?? Infinity),
      };
    });
    return countCampus(facts);
  }

  // ---- drives --------------------------------------------------------------

  async create(userId: string, input: CreateDriveInput) {
    const driveId = await this.prisma.$transaction(async (tx) => {
      const companyId = await this.resolveCompany(tx, userId, input);

      const clash = await tx.opportunity.findFirst({
        where: { userId, companyId, title: input.role, type: input.type },
        select: { id: true },
      });
      if (clash) {
        throw new DomainError(
          'ALREADY_EXISTS',
          'You already have that role listed for this company.',
          409,
          { existingOpportunityId: [clash.id] },
        );
      }

      const opportunity = await tx.opportunity.create({
        data: {
          userId,
          companyId,
          title: input.role,
          type: input.type,
          location: input.locationText ?? null,
          ctcText: input.compensationText ?? null,
          source: input.noticeText ? 'CAMPUS_NOTICE' : 'USER_ENTERED',
          confidence: 'CONFIRMED',
        },
      });

      const drive = await tx.campusDrive.create({
        data: {
          userId,
          companyId,
          opportunityId: opportunity.id,
          reference: input.reference ?? null,
          driveDate: toDate(input.driveDate),
          registrationOpensAt: toDate(input.registrationOpensAt),
          registrationClosesAt: toDate(input.registrationClosesAt),
          compensationText: input.compensationText ?? null,
          bondText: input.bondText ?? null,
          locationText: input.locationText ?? null,
          noticeText: input.noticeText ?? null,
          noticeUrl: input.noticeUrl ?? null,
          eligibilityRules: {
            create: input.rules.map((rule, index) => ruleData(rule, index)),
          },
          processStages: {
            create: DEFAULT_PROCESS_STAGES.map((stage, index) => ({
              name: stage.name,
              kind: stage.kind,
              sortOrder: index,
            })),
          },
        },
      });

      const application = await tx.application.create({
        data: {
          userId,
          opportunityId: opportunity.id,
          channel: 'ON_CAMPUS',
          stage: 'DISCOVERED',
          outcome: 'PENDING',
        },
      });
      await tx.applicationEvent.create({
        data: {
          userId,
          applicationId: application.id,
          type: 'CREATED',
          toStage: 'DISCOVERED',
          summary: 'Campus drive added',
        },
      });
      return drive.id;
    });

    await this.recordCheck(userId, driveId, false);
    return this.get(userId, driveId);
  }

  async update(userId: string, id: string, input: UpdateDriveInput) {
    const drive = await this.loadDrive(userId, id);
    const { role, type, isRegistered, attendance, ...rest } = input;

    const data: Prisma.CampusDriveUpdateInput = {};
    if (rest.driveDate !== undefined) data.driveDate = toDate(rest.driveDate);
    if (rest.registrationOpensAt !== undefined)
      data.registrationOpensAt = toDate(rest.registrationOpensAt);
    if (rest.registrationClosesAt !== undefined)
      data.registrationClosesAt = toDate(rest.registrationClosesAt);
    for (const key of [
      'locationText',
      'compensationText',
      'bondText',
      'reference',
      'noticeText',
      'noticeUrl',
    ] as const) {
      if (rest[key] !== undefined) data[key] = rest[key] || null;
    }
    if (attendance !== undefined) data.attendance = attendance;

    if (isRegistered !== undefined && isRegistered !== drive.isRegistered) {
      data.isRegistered = isRegistered;
      data.registeredAt = isRegistered ? new Date() : null;
      if (isRegistered && drive.attendance === 'NOT_APPLICABLE' && attendance === undefined) {
        data.attendance = 'REGISTERED';
      }
      if (!isRegistered && drive.attendance === 'REGISTERED' && attendance === undefined) {
        data.attendance = 'NOT_APPLICABLE';
      }
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.campusDrive.update({ where: { id }, data });
        if (
          role !== undefined ||
          type !== undefined ||
          rest.locationText !== undefined ||
          rest.compensationText !== undefined
        ) {
          await tx.opportunity.update({
            where: { id: drive.opportunityId },
            data: {
              ...(role !== undefined ? { title: role } : {}),
              ...(type !== undefined ? { type } : {}),
              ...(rest.locationText !== undefined ? { location: rest.locationText || null } : {}),
              ...(rest.compensationText !== undefined
                ? { ctcText: rest.compensationText || null }
                : {}),
            },
          });
        }
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new DomainError(
          'ALREADY_EXISTS',
          'You already have that role listed for this company.',
          409,
        );
      }
      throw error;
    }

    // Registering is the application act on campus, so it moves the stage forward.
    const application = drive.opportunity.applications[0];
    if (isRegistered === true && application) {
      await this.advance(userId, application.id, 'APPLIED', 'Registered for the drive');
    }

    return this.get(userId, id);
  }

  async remove(userId: string, id: string) {
    const drive = await this.loadDrive(userId, id);
    const mirrored = await this.prisma.calendarEvent.findMany({
      where: { userId, campusEvent: { campusDriveId: id } },
      select: { connectedAccountId: true, providerEventId: true },
    });
    await this.prisma.$transaction(async (tx) => {
      // Calendar rows mirror campus events; they would be orphaned, not cascaded.
      await tx.calendarEvent.deleteMany({ where: { userId, campusEvent: { campusDriveId: id } } });
      // The opportunity owns the drive and the application, and cascades to both.
      await tx.opportunity.delete({ where: { id: drive.opportunityId } });
    });
    await this.audit.record({
      userId,
      action: 'RESOURCE_DELETED',
      entityType: 'CampusDrive',
      entityId: id,
    });
    await this.calendar.purge(userId, mirrored);
  }

  // ---- eligibility ---------------------------------------------------------

  async addRule(userId: string, driveId: string, input: EligibilityRuleInput) {
    await this.ownership.assertOwned('campusDrive', driveId, userId, 'That drive');
    const count = await this.prisma.eligibilityRule.count({ where: { campusDriveId: driveId } });
    await this.prisma.eligibilityRule.create({
      data: { campusDriveId: driveId, ...ruleData(input, count) },
    });
    await this.recordCheck(userId, driveId, false);
    return this.get(userId, driveId);
  }

  async updateRule(userId: string, ruleId: string, input: EligibilityRuleInput) {
    const rule = await this.findRule(userId, ruleId);
    const config = ruleConfigOf(input);
    // Re-wording a manual rule means the student has not confirmed the new wording.
    const previous = rule.config as { confirmed?: boolean; description?: string } | null;
    if (
      isManualRule(input.type) &&
      previous?.confirmed &&
      previous.description === input.description
    ) {
      config.confirmed = true;
    }
    await this.prisma.eligibilityRule.update({
      where: { id: ruleId },
      data: {
        type: input.type,
        config: config as Prisma.InputJsonObject,
        label: describeRule(input.type, config),
      },
    });
    await this.recordCheck(userId, rule.campusDriveId, false);
    return this.get(userId, rule.campusDriveId);
  }

  /** The student's own answer to a rule the profile cannot check (FR-011). */
  async confirmRule(userId: string, ruleId: string, confirmed: boolean) {
    const rule = await this.findRule(userId, ruleId);
    if (!isManualRule(rule.type)) {
      throw new ValidationError(
        'That rule is checked from your profile, so there is nothing to tick.',
      );
    }
    const config = { ...((rule.config as object | null) ?? {}), confirmed };
    await this.prisma.eligibilityRule.update({
      where: { id: ruleId },
      data: { config: config as Prisma.InputJsonObject },
    });
    await this.recordCheck(userId, rule.campusDriveId, false);
    return this.get(userId, rule.campusDriveId);
  }

  async removeRule(userId: string, ruleId: string) {
    const rule = await this.findRule(userId, ruleId);
    await this.prisma.eligibilityRule.delete({ where: { id: ruleId } });
    await this.recordCheck(userId, rule.campusDriveId, false);
    return this.get(userId, rule.campusDriveId);
  }

  /** Re-evaluates against today's profile and stores the result. */
  async recheck(userId: string, driveId: string) {
    await this.ownership.assertOwned('campusDrive', driveId, userId, 'That drive');
    const result = await this.recordCheck(userId, driveId, true);
    return result;
  }

  // ---- process stages ------------------------------------------------------

  async addStage(userId: string, driveId: string, input: ProcessStageInput) {
    await this.ownership.assertOwned('campusDrive', driveId, userId, 'That drive');
    const last = await this.prisma.campusProcessStage.findFirst({
      where: { campusDriveId: driveId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    await this.prisma.campusProcessStage.create({
      data: {
        campusDriveId: driveId,
        name: input.name,
        kind: input.kind,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
    return this.get(userId, driveId);
  }

  async renameStage(userId: string, stageId: string, input: RenameStageInput) {
    const stage = await this.findStage(userId, stageId);
    await this.prisma.campusProcessStage.update({
      where: { id: stageId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
      },
    });
    return this.get(userId, stage.campusDriveId);
  }

  async removeStage(userId: string, stageId: string) {
    const stage = await this.findStage(userId, stageId);
    if (stage.outcome !== 'PENDING') {
      throw new ValidationError('That stage has a result recorded, so it stays in your history.');
    }
    await this.prisma.campusProcessStage.delete({ where: { id: stageId } });
    return this.get(userId, stage.campusDriveId);
  }

  /**
   * Records a stage result (FR-013).
   *
   * First time: a plain result. Changing one that was already recorded is a
   * correction (FR-015) and must be confirmed; the earlier result stays in the
   * application's history and the new event points at it.
   */
  async setOutcome(userId: string, stageId: string, input: StageOutcomeInput) {
    const stage = await this.findStage(userId, stageId);
    const previous = stage.outcome;
    if (previous === input.outcome) throw new ValidationError('It is already marked that way.');

    const isCorrection = previous !== 'PENDING';
    if (isCorrection && !input.confirmCorrection) {
      throw new DomainError(
        'CORRECTION_REQUIRED',
        'That changes a result you already recorded, so it will be kept as a correction. Confirm to continue.',
        409,
      );
    }

    const drive = await this.loadDrive(userId, stage.campusDriveId);
    const application = drive.opportunity.applications[0];
    const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
    const label = (o: typeof previous) => STAGE_OUTCOME_LABELS[o].label.toLowerCase();

    await this.prisma.$transaction(async (tx) => {
      await tx.campusProcessStage.update({
        where: { id: stageId },
        data: {
          outcome: input.outcome,
          resultAt: input.outcome === 'PENDING' ? null : occurredAt,
          ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
        },
      });

      if (application) {
        let corrects: string | null = null;
        if (isCorrection) {
          const earlier = await tx.applicationEvent.findFirst({
            where: {
              applicationId: application.id,
              userId,
              correctedBy: null,
              metadata: { path: ['campusStageId'], equals: stageId },
            },
            orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
            select: { id: true },
          });
          corrects = earlier?.id ?? null;
        }
        await tx.applicationEvent.create({
          data: {
            userId,
            applicationId: application.id,
            type: stage.kind === 'ONLINE_ASSESSMENT' ? 'ASSESSMENT_RECORDED' : 'OUTCOME_RECORDED',
            summary: isCorrection
              ? `Corrected ${stage.name}: ${label(previous)} to ${label(input.outcome)}`
              : `${stage.name}: ${label(input.outcome)}`,
            metadata: {
              campusStageId: stageId,
              from: previous,
              to: input.outcome,
              correction: isCorrection,
            },
            occurredAt,
            correctsEventId: corrects,
          },
        });
        await tx.application.update({
          where: { id: application.id },
          data: { lastActivityAt: new Date() },
        });
      }
    });

    // What the result means for the application's stage.
    if (application) {
      const mapped = applicationStageFor(stage.kind);
      const rejectedByThis = previous === 'NOT_CLEARED' && application.stage === 'REJECTED';
      if (input.outcome === 'NOT_CLEARED') {
        await this.advance(
          userId,
          application.id,
          'REJECTED',
          `${stage.name}: not cleared`,
          occurredAt,
        );
      } else if (rejectedByThis) {
        // The rejection came from this result, and the result was wrong: put the
        // application back where the student had actually got to. The rejection
        // stays in the history, superseded by the correction.
        const events = application.events.filter(
          (e) => e.toStage !== 'REJECTED' && e.toStage !== 'WITHDRAWN',
        );
        const restore = furthestStage(events) ?? mapped ?? 'APPLIED';
        await this.advance(
          userId,
          application.id,
          restore,
          `Corrected ${stage.name} result`,
          occurredAt,
          true,
        );
      } else if ((input.outcome === 'CLEARED' || input.outcome === 'WAITLISTED') && mapped) {
        await this.advance(
          userId,
          application.id,
          mapped,
          `${stage.name} result recorded`,
          occurredAt,
        );
      }
    }

    return this.get(userId, stage.campusDriveId);
  }

  // ---- events --------------------------------------------------------------

  async addEvent(userId: string, driveId: string, input: CampusEventInput) {
    const drive = await this.loadDrive(userId, driveId);
    const startsAt = new Date(input.startsAt);
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= startsAt) throw new ValidationError('It has to end after it starts.');

    const application = drive.opportunity.applications[0];
    const title = input.title || CAMPUS_EVENT_LABELS[input.type].label;

    let calendarEventId: string | undefined;
    await this.prisma.$transaction(async (tx) => {
      const event = await tx.campusEvent.create({
        data: {
          userId,
          campusDriveId: driveId,
          applicationId: application?.id ?? null,
          type: input.type,
          title,
          startsAt,
          endsAt,
          location: input.location ?? null,
          meetingUrl: input.meetingUrl ?? null,
          instructions: input.instructions ?? null,
          ...(input.attendance ? { attendance: input.attendance } : {}),
        },
      });
      // ColdPrep stays the system of record: the calendar row is ours, and any
      // provider mirror (2.2) hangs off it. This is what puts the event on the
      // dashboard's Upcoming list.
      const mirror = await tx.calendarEvent.create({
        data: {
          userId,
          campusEventId: event.id,
          applicationId: application?.id ?? null,
          title,
          category: calendarCategoryFor(input.type),
          startsAt,
          endsAt,
          location: input.location ?? null,
          meetingUrl: input.meetingUrl ?? null,
        },
      });
      calendarEventId = mirror.id;
      if (application) {
        await tx.applicationEvent.create({
          data: {
            userId,
            applicationId: application.id,
            type: 'EVENT_SCHEDULED',
            summary: `${title} scheduled`,
            metadata: { campusEventId: event.id, type: input.type },
            occurredAt: new Date(),
          },
        });
        await tx.application.update({
          where: { id: application.id },
          data: { lastActivityAt: new Date() },
        });
      }
    });

    // Reminders, and the push to a connected calendar if the student mirrors everything.
    if (calendarEventId) await this.calendar.afterCreate(userId, calendarEventId);

    if (application && input.attendance === 'ATTENDED') {
      const stage = applicationStageFor(input.type);
      if (stage) await this.advance(userId, application.id, stage, `Attended: ${title}`, startsAt);
    }
    return this.get(userId, driveId);
  }

  async updateEvent(userId: string, eventId: string, input: UpdateCampusEventInput) {
    const event = await this.prisma.campusEvent.findFirst({ where: { id: eventId, userId } });
    if (!event) throw new NotFoundError('That event');

    const startsAt = input.startsAt ? new Date(input.startsAt) : event.startsAt;
    const endsAt =
      input.endsAt === undefined ? event.endsAt : input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= startsAt) throw new ValidationError('It has to end after it starts.');

    const type = input.type ?? event.type;
    const title = input.title || event.title;
    const rescheduled = startsAt.getTime() !== event.startsAt.getTime();

    await this.prisma.$transaction(async (tx) => {
      await tx.campusEvent.update({
        where: { id: eventId },
        data: {
          type,
          title,
          startsAt,
          endsAt,
          ...(input.location !== undefined ? { location: input.location || null } : {}),
          ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl || null } : {}),
          ...(input.instructions !== undefined ? { instructions: input.instructions || null } : {}),
          ...(input.attendance ? { attendance: input.attendance } : {}),
        },
      });
      await tx.calendarEvent.updateMany({
        where: { campusEventId: eventId, userId },
        data: {
          title,
          category: calendarCategoryFor(type),
          startsAt,
          endsAt,
          ...(input.location !== undefined ? { location: input.location || null } : {}),
          ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl || null } : {}),
        },
      });
      if (rescheduled && event.applicationId) {
        await tx.applicationEvent.create({
          data: {
            userId,
            applicationId: event.applicationId,
            type: 'EVENT_SCHEDULED',
            summary: `${title} rescheduled`,
            metadata: { campusEventId: eventId, type },
          },
        });
      }
    });

    const mirrors = await this.prisma.calendarEvent.findMany({
      where: { campusEventId: eventId, userId },
      select: { id: true },
    });
    await this.calendar.afterChange(
      userId,
      mirrors.map((m) => m.id),
    );

    if (input.attendance === 'ATTENDED' && event.attendance !== 'ATTENDED' && event.applicationId) {
      const stage = applicationStageFor(type);
      if (stage)
        await this.advance(userId, event.applicationId, stage, `Attended: ${title}`, startsAt);
    }
    return this.get(userId, event.campusDriveId);
  }

  async removeEvent(userId: string, eventId: string) {
    const event = await this.prisma.campusEvent.findFirst({ where: { id: eventId, userId } });
    if (!event) throw new NotFoundError('That event');
    const mirrored = await this.prisma.calendarEvent.findMany({
      where: { campusEventId: eventId, userId },
      select: { connectedAccountId: true, providerEventId: true },
    });
    await this.prisma.$transaction(async (tx) => {
      await tx.calendarEvent.deleteMany({ where: { campusEventId: eventId, userId } });
      await tx.campusEvent.delete({ where: { id: eventId } });
      // History is never deleted: removing an event adds a line, it does not erase one.
      if (event.applicationId) {
        await tx.applicationEvent.create({
          data: {
            userId,
            applicationId: event.applicationId,
            type: 'EVENT_SCHEDULED',
            summary: `${event.title} removed from the schedule`,
            metadata: { campusEventId: eventId, removed: true },
          },
        });
      }
    });
    await this.calendar.purge(userId, mirrored);
    return this.get(userId, event.campusDriveId);
  }

  // ---- internals -----------------------------------------------------------

  private async loadDrive(userId: string, id: string): Promise<DriveRow> {
    const drive = await this.prisma.campusDrive.findFirst({
      where: { id, userId },
      include: DRIVE_INCLUDE,
    });
    if (!drive) throw new NotFoundError('That drive');
    return drive;
  }

  private async findRule(userId: string, ruleId: string) {
    const rule = await this.prisma.eligibilityRule.findFirst({
      where: { id: ruleId, campusDrive: { userId } },
    });
    if (!rule) throw new NotFoundError('That rule');
    return rule;
  }

  private async findStage(userId: string, stageId: string) {
    const stage = await this.prisma.campusProcessStage.findFirst({
      where: { id: stageId, campusDrive: { userId } },
    });
    if (!stage) throw new NotFoundError('That stage');
    return stage;
  }

  /**
   * Moves the application toward `target` if that is a plain forward move or an
   * exit. A backward move is a correction and is only made when the caller has
   * already had the student confirm one, so a campus event can never quietly
   * rewind a pipeline.
   */
  private async advance(
    userId: string,
    applicationId: string,
    target: ApplicationStage,
    note: string,
    occurredAt?: Date,
    allowCorrection = false,
  ): Promise<void> {
    const application = await this.prisma.application.findFirst({
      where: { id: applicationId, userId },
      select: { stage: true },
    });
    if (!application) return;
    const plan = planStageChange(application.stage, target);
    if (plan.kind === 'NONE') return;
    if (plan.kind === 'CORRECTION' && !allowCorrection) return;
    await this.applications.changeStage(userId, applicationId, {
      toStage: target,
      note,
      occurredAt: occurredAt?.toISOString(),
      confirmCorrection: plan.kind === 'CORRECTION',
    });
  }

  private async resolveCompany(
    tx: Prisma.TransactionClient,
    userId: string,
    input: CreateDriveInput,
  ): Promise<string> {
    if (input.companyId) {
      const owned = await tx.company.findFirst({
        where: { id: input.companyId, userId },
        select: { id: true },
      });
      if (!owned) throw new NotFoundError('That company');
      return owned.id;
    }
    const name = input.companyName as string;

    // Duplicate prevention by domain, then by name, so a company the student
    // already tracks off-campus is reused rather than split in two.
    const existing = await tx.company.findFirst({
      where: {
        userId,
        OR: [
          ...(input.domain ? [{ domain: input.domain }] : []),
          { name: { equals: name, mode: 'insensitive' as const } },
        ],
      },
      select: { id: true },
    });
    if (existing) return existing.id;

    const created = await tx.company.create({
      data: {
        userId,
        name,
        domain: input.domain ?? null,
        source: 'USER_ENTERED',
        confidence: 'CONFIRMED',
      },
    });
    return created.id;
  }

  private async eligibilityProfile(userId: string): Promise<EligibilityProfile> {
    const p = await this.prisma.studentProfile.findUnique({ where: { userId } });
    return {
      cgpa: p?.cgpa != null ? Number(p.cgpa) : null,
      cgpaScale: p?.cgpaScale != null ? Number(p.cgpaScale) : 10,
      branch: p?.branch ?? null,
      graduationYear: p?.graduationYear ?? null,
      activeBacklogs: p?.activeBacklogs ?? 0,
      totalBacklogs: p?.totalBacklogs ?? 0,
    };
  }

  private async offerApplicationIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.application.findMany({
      where: { userId, channel: 'ON_CAMPUS', stage: { in: OFFER_STAGES } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  private evaluate(
    drive: DriveRow,
    profile: EligibilityProfile,
    offerIds: string[],
  ): EligibilityResult {
    const applicationId = drive.opportunity.applications[0]?.id;
    // An offer from this very drive does not make the student ineligible for it.
    const hasExistingOffer = offerIds.some((id) => id !== applicationId);
    return evaluateEligibility(
      drive.eligibilityRules.map((r) => ({
        id: r.id,
        type: r.type,
        config: r.config,
        label: r.label,
      })),
      profile,
      { hasExistingOffer },
    );
  }

  /** Stores a snapshot when the verdict changed, or always when `force` is set. */
  private async recordCheck(
    userId: string,
    driveId: string,
    force: boolean,
  ): Promise<EligibilityResult> {
    const [drive, profile, offerIds] = await Promise.all([
      this.loadDrive(userId, driveId),
      this.eligibilityProfile(userId),
      this.offerApplicationIds(userId),
    ]);
    const result = this.evaluate(drive, profile, offerIds);

    const latest = await this.prisma.eligibilityCheck.findFirst({
      where: { campusDriveId: driveId },
      orderBy: { evaluatedAt: 'desc' },
    });
    const changed =
      !latest ||
      latest.failedRuleLabel !== (result.decidedBy?.label ?? null) ||
      latest.isEligible !== (result.verdict === 'ELIGIBLE');
    if (force || changed) {
      await this.prisma.eligibilityCheck.create({
        data: {
          campusDriveId: driveId,
          isEligible: result.verdict === 'ELIGIBLE',
          results: result.results as unknown as Prisma.InputJsonValue,
          failedRuleType:
            result.verdict === 'NOT_ELIGIBLE' ? (result.decidedBy?.type ?? null) : null,
          failedRuleLabel: result.decidedBy?.label ?? null,
        },
      });
    }
    return result;
  }

  private present(drive: DriveRow, profile: EligibilityProfile, offerIds: string[], now: Date) {
    const application = drive.opportunity.applications[0] ?? null;
    const stage: ApplicationStage = application?.stage ?? 'DISCOVERED';
    const nextEvent = drive.campusEvents.find((e) => e.startsAt.getTime() >= now.getTime()) ?? null;

    return {
      id: drive.id,
      isDemo: drive.isDemo,
      company: drive.company,
      role: drive.opportunity.title,
      type: drive.opportunity.type,
      driveDate: drive.driveDate,
      locationText: drive.locationText,
      compensationText: drive.compensationText,
      isRegistered: drive.isRegistered,
      attendance: drive.attendance,
      application: application
        ? { id: application.id, stage: application.stage, outcome: application.outcome }
        : null,
      currentStage: currentStageName(drive.processStages, stage),
      nextEvent: nextEvent
        ? {
            id: nextEvent.id,
            type: nextEvent.type,
            title: nextEvent.title,
            startsAt: nextEvent.startsAt,
          }
        : null,
      eligibility: this.evaluate(drive, profile, offerIds),
    };
  }
}

function toDate(value: string | undefined): Date | null {
  return value ? new Date(value) : null;
}

function ruleData(rule: EligibilityRuleInput, sortOrder: number) {
  const config = ruleConfigOf(rule);
  return {
    type: rule.type,
    config: config as Prisma.InputJsonObject,
    label: describeRule(rule.type, config),
    sortOrder,
  };
}
