import { Injectable } from '@nestjs/common';
import {
  ASSESSMENT_TYPE_LABELS,
  RECORD_PROMPT_DAYS,
  addEvidence,
  assessmentTypeFor,
  isRepeated,
  occurrencesOf,
  rankWeaknesses,
  roundTitle,
  weaknessKey,
  type CreateRoundInput,
  type LessonInput,
  type QuestionInput,
  type RoundsForQuery,
  type UpdateQuestionInput,
  type UpdateRoundInput,
  type UpdateWeaknessInput,
  type WeaknessEvidence,
  type WeaknessInput,
  type WeaknessSeverity,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { AuditService } from '../audit/audit.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';

const DAY = 86_400_000;
const SEVERITY_RANK: Record<WeaknessSeverity, number> = { MINOR: 1, MODERATE: 2, CRITICAL: 3 };

const roundInclude = {
  application: {
    select: {
      id: true,
      stage: true,
      opportunity: {
        select: {
          title: true,
          company: { select: { id: true, name: true, logoUrl: true } },
        },
      },
    },
  },
  questions: {
    orderBy: { createdAt: 'asc' as const },
    include: { topic: { select: { id: true, name: true } } },
  },
  lessons: { orderBy: { createdAt: 'asc' as const } },
} as const;

type RoundRow = NonNullable<Awaited<ReturnType<MemoryService['loadRound']>>>;
type WeaknessRow = Awaited<ReturnType<MemoryService['loadWeaknesses']>>[number];

/**
 * Placement Memory (FR-062, FR-063, UI 27): what was asked in a round, how it felt, what went
 * wrong and what was learned, and the weaknesses that keep coming back across rounds.
 *
 * Everything is the student's own account: weaknesses are written down by them and only
 * counted here, by the words of their label (`weaknessKey`). Recording a round writes an
 * `ASSESSMENT_RECORDED` event on the application, so it is part of that application's history
 * (SRS 12.5); that history is append-only, so deleting a round adds a line rather than
 * removing one (NFR-015). The user id always comes from the session (NFR-007).
 */
@Injectable()
export class MemoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly audit: AuditService,
  ) {}

  // ---- reading --------------------------------------------------------------------------

  private loadRound(userId: string, id: string) {
    return this.prisma.assessmentRecord.findFirst({
      where: { id, userId },
      include: roundInclude,
    });
  }

  private loadWeaknesses(userId: string) {
    return this.prisma.weakness.findMany({
      where: { userId },
      include: { topic: { select: { id: true, name: true } } },
    });
  }

  private shapeWeakness(w: WeaknessRow) {
    const evidence = (w.evidence as unknown as WeaknessEvidence[]) ?? [];
    return {
      id: w.id,
      label: w.label,
      severity: w.severity,
      occurrences: w.occurrences,
      repeated: isRepeated(w.occurrences),
      firstSeenAt: w.firstSeenAt,
      lastSeenAt: w.lastSeenAt,
      resolvedAt: w.resolvedAt,
      topic: w.topic,
      evidence,
      isDemo: w.isDemo,
    };
  }

  private shapeRound(round: RoundRow, weaknesses: WeaknessRow[]) {
    const company = round.application.opportunity.company;
    return {
      id: round.id,
      title: roundTitle(company.name, round.type),
      type: round.type,
      typeLabel: ASSESSMENT_TYPE_LABELS[round.type],
      occurredAt: round.occurredAt,
      durationMinutes: round.durationMinutes,
      confidence: round.confidence,
      outcome: round.outcome,
      platform: round.platform,
      notes: round.notes,
      mistakes: round.mistakes,
      isDemo: round.isDemo,
      calendarEventId: round.calendarEventId,
      company,
      application: {
        id: round.application.id,
        title: round.application.opportunity.title,
        stage: round.application.stage,
      },
      questions: round.questions.map((q) => ({
        id: q.id,
        text: q.text,
        answerNotes: q.answerNotes,
        difficulty: q.difficulty,
        wasSolved: q.wasSolved,
        topic: q.topic,
      })),
      lessons: round.lessons.map((l) => ({ id: l.id, text: l.text })),
      weaknesses: weaknesses
        .filter((w) =>
          ((w.evidence as unknown as WeaknessEvidence[]) ?? []).some(
            (e) => e.assessmentId === round.id && !e.roundDeleted,
          ),
        )
        .map((w) => ({
          id: w.id,
          label: w.label,
          severity: w.severity,
          occurrences: w.occurrences,
          repeated: isRepeated(w.occurrences),
        })),
    };
  }

  /** A round with everything on it. */
  async getRound(userId: string, id: string) {
    const round = await this.loadRound(userId, id);
    if (!round) throw new NotFoundError('That round');
    return this.shapeRound(round, await this.loadWeaknesses(userId));
  }

  /** The Placement Memory page (UI 27). */
  async overview(userId: string) {
    const [rounds, weaknesses, due] = await Promise.all([
      this.prisma.assessmentRecord.findMany({
        where: { userId },
        orderBy: { occurredAt: 'desc' },
        take: 100,
        include: roundInclude,
      }),
      this.loadWeaknesses(userId),
      this.due(userId),
    ]);
    const shapedWeaknesses = rankWeaknesses(weaknesses.map((w) => this.shapeWeakness(w)));
    // Open ones lead; ones the student has marked resolved follow, as history.
    const open = shapedWeaknesses.filter((w) => !w.resolvedAt);
    const resolved = shapedWeaknesses.filter((w) => w.resolvedAt);
    return {
      rounds: rounds.map((r) => this.shapeRound(r, weaknesses)),
      weaknesses: [...open, ...resolved],
      due,
      stats: {
        rounds: rounds.length,
        questions: rounds.reduce((n, r) => n + r.questions.length, 0),
        repeated: open.filter((w) => w.repeated).length,
      },
    };
  }

  /** The rounds recorded for one application, for its own page (SRS 12.5). */
  async forApplication(userId: string, query: RoundsForQuery) {
    await this.ownership.assertOwned(
      'application',
      query.applicationId,
      userId,
      'That application',
    );
    const [rounds, weaknesses] = await Promise.all([
      this.prisma.assessmentRecord.findMany({
        where: { userId, applicationId: query.applicationId },
        orderBy: { occurredAt: 'desc' },
        include: roundInclude,
      }),
      this.loadWeaknesses(userId),
    ]);
    return rounds.map((r) => this.shapeRound(r, weaknesses));
  }

  /**
   * Assessments and interviews that have passed with no record, so the student is asked while
   * they still remember (UI 27). Only events on an application can be recorded, since a record
   * belongs to one; an event is offered for two weeks and never again once recorded or skipped.
   */
  async due(userId: string) {
    const now = new Date();
    const events = await this.prisma.calendarEvent.findMany({
      where: {
        userId,
        category: { in: ['ONLINE_ASSESSMENT', 'INTERVIEW'] },
        applicationId: { not: null },
        startsAt: { gte: new Date(now.getTime() - RECORD_PROMPT_DAYS * DAY), lt: now },
        assessment: null,
      },
      orderBy: { startsAt: 'desc' },
      take: 10,
      include: {
        application: {
          select: {
            id: true,
            stage: true,
            opportunity: { select: { title: true, company: { select: { id: true, name: true } } } },
          },
        },
      },
    });
    return events.flatMap((e) => {
      if (!e.application) return [];
      const type = assessmentTypeFor(e, e.application.stage);
      const company = e.application.opportunity.company;
      return [
        {
          eventId: e.id,
          title: roundTitle(company.name, type),
          type,
          typeLabel: ASSESSMENT_TYPE_LABELS[type],
          startsAt: e.startsAt,
          company,
          application: { id: e.application.id, title: e.application.opportunity.title },
        },
      ];
    });
  }

  // ---- recording a round ---------------------------------------------------------------------

  async createRound(userId: string, input: CreateRoundInput) {
    await this.ownership.assertOwned(
      'application',
      input.applicationId,
      userId,
      'That application',
    );
    if (input.calendarEventId) {
      await this.ownership.assertOwned(
        'calendarEvent',
        input.calendarEventId,
        userId,
        'That event',
      );
      const taken = await this.prisma.assessmentRecord.findUnique({
        where: { calendarEventId: input.calendarEventId },
        select: { id: true },
      });
      if (taken) throw new ConflictError('That event already has a record.');
    }
    await this.assertTopics([
      ...(input.questions ?? []).map((q) => q.topicId),
      ...(input.weaknesses ?? []).map((w) => w.topicId),
    ]);

    const application = await this.prisma.application.findFirstOrThrow({
      where: { id: input.applicationId, userId },
      select: { opportunity: { select: { company: { select: { name: true } } } } },
    });
    const title = roundTitle(application.opportunity.company.name, input.type);
    const occurredAt = new Date(input.occurredAt);

    const id = await this.prisma.$transaction(async (tx) => {
      const round = await tx.assessmentRecord.create({
        data: {
          userId,
          applicationId: input.applicationId,
          type: input.type,
          occurredAt,
          durationMinutes: input.durationMinutes ?? null,
          confidence: input.confidence ?? null,
          outcome: input.outcome,
          platform: input.platform ?? null,
          notes: input.notes ?? null,
          mistakes: input.mistakes ?? null,
          calendarEventId: input.calendarEventId ?? null,
          questions: {
            create: (input.questions ?? []).map((q) => ({
              userId,
              text: q.text,
              answerNotes: q.answerNotes ?? null,
              difficulty: q.difficulty ?? null,
              wasSolved: q.wasSolved ?? null,
              topicId: q.topicId ?? null,
            })),
          },
          lessons: { create: (input.lessons ?? []).map((l) => ({ userId, text: l.text })) },
        },
      });
      for (const w of input.weaknesses ?? []) {
        await this.recordWeakness(
          tx,
          userId,
          { ...w, assessmentId: round.id },
          {
            id: round.id,
            title,
            occurredAt,
          },
        );
      }
      await tx.applicationEvent.create({
        data: {
          userId,
          applicationId: input.applicationId,
          type: 'ASSESSMENT_RECORDED',
          summary: summary(title, input),
          occurredAt,
          metadata: { assessmentId: round.id, outcome: input.outcome },
        },
      });
      await tx.application.update({
        where: { id: input.applicationId },
        data: { lastActivityAt: new Date() },
      });
      return round.id;
    });
    return this.getRound(userId, id);
  }

  async updateRound(userId: string, id: string, input: UpdateRoundInput) {
    const round = await this.loadRound(userId, id);
    if (!round) throw new NotFoundError('That round');
    await this.prisma.assessmentRecord.update({
      where: { id },
      data: {
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.occurredAt !== undefined ? { occurredAt: new Date(input.occurredAt) } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
        ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
        ...(input.platform !== undefined ? { platform: input.platform || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
        ...(input.mistakes !== undefined ? { mistakes: input.mistakes || null } : {}),
      },
    });
    if (input.type !== undefined || input.occurredAt !== undefined) {
      await this.refreshEvidence(userId, id);
    }
    return this.getRound(userId, id);
  }

  /**
   * Deleting a round deletes what was recorded on it, but not what it taught: a weakness stays,
   * with the round kept in its evidence as text and no longer counted, so removing one record
   * does not erase a pattern. The application's history is append-only, so a line is added to it
   * (NFR-015).
   */
  async deleteRound(userId: string, id: string) {
    const round = await this.loadRound(userId, id);
    if (!round) throw new NotFoundError('That round');
    const title = roundTitle(round.application.opportunity.company.name, round.type);

    await this.prisma.$transaction(async (tx) => {
      const weaknesses = await tx.weakness.findMany({ where: { userId } });
      for (const w of weaknesses) {
        const evidence = (w.evidence as unknown as WeaknessEvidence[]) ?? [];
        if (!evidence.some((e) => e.assessmentId === id)) continue;
        const next = evidence.map((e) =>
          e.assessmentId === id ? { ...e, assessmentId: null, roundDeleted: true } : e,
        );
        await tx.weakness.update({
          where: { id: w.id },
          data: {
            evidence: next as never,
            occurrences: occurrencesOf(next),
            assessmentId: w.assessmentId === id ? null : w.assessmentId,
          },
        });
      }
      await tx.question.deleteMany({ where: { userId, assessmentId: id } });
      await tx.lesson.deleteMany({ where: { userId, assessmentId: id } });
      await tx.assessmentRecord.delete({ where: { id } });
      await tx.applicationEvent.create({
        data: {
          userId,
          applicationId: round.applicationId,
          type: 'ASSESSMENT_RECORDED',
          summary: `Removed the record of ${title.toLowerCase()}`,
          metadata: { assessmentId: id, removed: true },
        },
      });
    });
    await this.audit.record({
      userId,
      action: 'RESOURCE_DELETED',
      entityType: 'AssessmentRecord',
      entityId: id,
    });
  }

  // ---- questions and lessons -----------------------------------------------------------------

  async addQuestion(userId: string, roundId: string, input: QuestionInput) {
    await this.mustOwnRound(userId, roundId);
    await this.assertTopics([input.topicId]);
    await this.prisma.question.create({
      data: {
        userId,
        assessmentId: roundId,
        text: input.text,
        answerNotes: input.answerNotes ?? null,
        difficulty: input.difficulty ?? null,
        wasSolved: input.wasSolved ?? null,
        topicId: input.topicId ?? null,
      },
    });
    return this.getRound(userId, roundId);
  }

  async updateQuestion(userId: string, id: string, input: UpdateQuestionInput) {
    const q = await this.prisma.question.findFirst({ where: { id, userId } });
    if (!q?.assessmentId) throw new NotFoundError('That question');
    await this.assertTopics([input.topicId]);
    await this.prisma.question.update({
      where: { id },
      data: {
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.answerNotes !== undefined ? { answerNotes: input.answerNotes || null } : {}),
        ...(input.difficulty !== undefined ? { difficulty: input.difficulty || null } : {}),
        ...(input.wasSolved !== undefined ? { wasSolved: input.wasSolved } : {}),
        ...(input.topicId !== undefined ? { topicId: input.topicId } : {}),
      },
    });
    return this.getRound(userId, q.assessmentId);
  }

  async removeQuestion(userId: string, id: string) {
    const q = await this.prisma.question.findFirst({ where: { id, userId } });
    if (!q?.assessmentId) throw new NotFoundError('That question');
    await this.prisma.question.delete({ where: { id } });
    return this.getRound(userId, q.assessmentId);
  }

  async addLesson(userId: string, roundId: string, input: LessonInput) {
    await this.mustOwnRound(userId, roundId);
    await this.prisma.lesson.create({ data: { userId, assessmentId: roundId, text: input.text } });
    return this.getRound(userId, roundId);
  }

  async updateLesson(userId: string, id: string, input: LessonInput) {
    const l = await this.prisma.lesson.findFirst({ where: { id, userId } });
    if (!l?.assessmentId) throw new NotFoundError('That lesson');
    await this.prisma.lesson.update({ where: { id }, data: { text: input.text } });
    return this.getRound(userId, l.assessmentId);
  }

  async removeLesson(userId: string, id: string) {
    const l = await this.prisma.lesson.findFirst({ where: { id, userId } });
    if (!l?.assessmentId) throw new NotFoundError('That lesson');
    await this.prisma.lesson.delete({ where: { id } });
    return this.getRound(userId, l.assessmentId);
  }

  // ---- weaknesses (FR-063) -------------------------------------------------------------------

  /** Written down against a round, or directly. The same weakness again is a repeat, not a copy. */
  async addWeakness(userId: string, input: WeaknessInput) {
    await this.assertTopics([input.topicId]);
    let round: { id: string; title: string; occurredAt: Date } | undefined;
    if (input.assessmentId) {
      const row = await this.mustOwnRound(userId, input.assessmentId);
      round = {
        id: row.id,
        title: roundTitle(row.application.opportunity.company.name, row.type),
        occurredAt: row.occurredAt,
      };
    }
    const id = await this.prisma.$transaction((tx) =>
      this.recordWeakness(tx, userId, input, round),
    );
    const found = (await this.loadWeaknesses(userId)).find((w) => w.id === id);
    return this.shapeWeakness(found as WeaknessRow);
  }

  async updateWeakness(userId: string, id: string, input: UpdateWeaknessInput) {
    const w = await this.prisma.weakness.findFirst({ where: { id, userId } });
    if (!w) throw new NotFoundError('That weakness');
    await this.assertTopics([input.topicId]);
    if (input.label !== undefined && weaknessKey(input.label) !== weaknessKey(w.label)) {
      const clash = (await this.loadWeaknesses(userId)).find(
        (o) => o.id !== id && weaknessKey(o.label) === weaknessKey(input.label as string),
      );
      if (clash) throw new ConflictError('You already have a weakness with those words.');
    }
    await this.prisma.weakness.update({
      where: { id },
      data: {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.severity !== undefined ? { severity: input.severity } : {}),
        ...(input.topicId !== undefined ? { topicId: input.topicId } : {}),
        ...(input.resolved !== undefined ? { resolvedAt: input.resolved ? new Date() : null } : {}),
      },
    });
    const found = (await this.loadWeaknesses(userId)).find((o) => o.id === id);
    return this.shapeWeakness(found as WeaknessRow);
  }

  /** Takes a weakness off one round only, keeping it where else it came up. */
  async removeFromRound(userId: string, roundId: string, weaknessId: string) {
    await this.mustOwnRound(userId, roundId);
    const w = await this.prisma.weakness.findFirst({ where: { id: weaknessId, userId } });
    if (!w) throw new NotFoundError('That weakness');
    const evidence = (w.evidence as unknown as WeaknessEvidence[]) ?? [];
    const next = evidence.filter((e) => e.assessmentId !== roundId);
    if (next.length === 0) {
      await this.prisma.weakness.delete({ where: { id: weaknessId } });
    } else {
      await this.prisma.weakness.update({
        where: { id: weaknessId },
        data: {
          evidence: next as never,
          occurrences: occurrencesOf(next),
          assessmentId: w.assessmentId === roundId ? null : w.assessmentId,
        },
      });
    }
    return this.getRound(userId, roundId);
  }

  async removeWeakness(userId: string, id: string) {
    const w = await this.prisma.weakness.findFirst({ where: { id, userId } });
    if (!w) throw new NotFoundError('That weakness');
    await this.prisma.weakness.delete({ where: { id } });
    await this.audit.record({
      userId,
      action: 'RESOURCE_DELETED',
      entityType: 'Weakness',
      entityId: id,
    });
  }

  // ---- internals ----------------------------------------------------------------------------

  private async mustOwnRound(userId: string, id: string) {
    const round = await this.loadRound(userId, id);
    if (!round) throw new NotFoundError('That round');
    return round;
  }

  private async assertTopics(ids: (string | null | undefined)[]): Promise<void> {
    const wanted = [...new Set(ids.filter((i): i is string => Boolean(i)))];
    if (wanted.length === 0) return;
    const found = await this.prisma.topic.count({ where: { id: { in: wanted } } });
    if (found !== wanted.length) throw new ValidationError('One of those topics does not exist.');
  }

  /**
   * Adds a weakness, or counts one more time it came up if the student already has one with the
   * same words. Recording the same round twice does not count twice, a repeat reopens a weakness
   * marked resolved, and a higher severity is kept.
   */
  private async recordWeakness(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    userId: string,
    input: WeaknessInput,
    round?: { id: string; title: string; occurredAt: Date },
  ): Promise<string> {
    const at = round?.occurredAt ?? new Date();
    const entry: WeaknessEvidence = {
      assessmentId: round?.id ?? null,
      round: round?.title ?? 'Written down directly',
      at: at.toISOString(),
    };
    const key = weaknessKey(input.label);
    const existing = (await tx.weakness.findMany({ where: { userId } })).find(
      (w) => weaknessKey(w.label) === key,
    );

    if (!existing) {
      const created = await tx.weakness.create({
        data: {
          userId,
          label: input.label,
          severity: input.severity,
          topicId: input.topicId ?? null,
          assessmentId: round?.id ?? null,
          evidence: [entry] as never,
          occurrences: 1,
          firstSeenAt: at,
          lastSeenAt: at,
        },
      });
      return created.id;
    }

    const before = (existing.evidence as unknown as WeaknessEvidence[]) ?? [];
    const evidence = addEvidence(before, entry);
    if (evidence.length === before.length && entry.assessmentId) return existing.id;
    await tx.weakness.update({
      where: { id: existing.id },
      data: {
        evidence: evidence as never,
        occurrences: occurrencesOf(evidence),
        lastSeenAt: at > existing.lastSeenAt ? at : existing.lastSeenAt,
        firstSeenAt: at < existing.firstSeenAt ? at : existing.firstSeenAt,
        resolvedAt: null,
        severity:
          SEVERITY_RANK[input.severity] > SEVERITY_RANK[existing.severity]
            ? input.severity
            : existing.severity,
        topicId: existing.topicId ?? input.topicId ?? null,
      },
    });
    return existing.id;
  }

  /** After a round's type or date changes, the evidence that names it is brought up to date. */
  private async refreshEvidence(userId: string, roundId: string): Promise<void> {
    const round = await this.loadRound(userId, roundId);
    if (!round) return;
    const title = roundTitle(round.application.opportunity.company.name, round.type);
    const weaknesses = await this.prisma.weakness.findMany({ where: { userId } });
    for (const w of weaknesses) {
      const evidence = (w.evidence as unknown as WeaknessEvidence[]) ?? [];
      if (!evidence.some((e) => e.assessmentId === roundId)) continue;
      const next = evidence.map((e) =>
        e.assessmentId === roundId ? { ...e, round: title, at: round.occurredAt.toISOString() } : e,
      );
      await this.prisma.weakness.update({ where: { id: w.id }, data: { evidence: next as never } });
    }
  }
}

/** One line for the application's timeline. */
function summary(title: string, input: CreateRoundInput): string {
  const parts: string[] = [];
  const q = input.questions?.length ?? 0;
  const l = input.lessons?.length ?? 0;
  if (input.outcome === 'SKIPPED') return `Marked ${title.toLowerCase()} as not taken`;
  if (q) parts.push(`${q} question${q === 1 ? '' : 's'}`);
  if (l) parts.push(`${l} lesson${l === 1 ? '' : 's'}`);
  return `Recorded ${title.toLowerCase()}${parts.length ? `: ${parts.join(', ')}` : ''}`;
}
