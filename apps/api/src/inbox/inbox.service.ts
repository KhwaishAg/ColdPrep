import { Injectable } from '@nestjs/common';
import {
  QUEUE_NAMES,
  REPLY_LABELS,
  STAGE_LABELS,
  planStageChange,
  type ApplicationStage,
  type ConfirmSuggestionInput,
  type InboxQuery,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { AuditService } from '../audit/audit.service';
import { OwnershipService } from '../common/ownership.service';
import { ApplicationService } from '../application/application.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';

/** The most replies the inbox lists at once. A placement season is a few dozen, not thousands. */
const LIST_LIMIT = 300;

/**
 * The Placement Inbox (FR-031 to FR-036, UI 22).
 *
 * Everything here starts from replies ColdPrep has already stored, and every suggestion is
 * only a suggestion: the one place an application changes because of an email is `confirm`,
 * and it only runs when the student asks it to (NFR-016). The user id always comes from the
 * session (NFR-007).
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly ownership: OwnershipService,
    private readonly applications: ApplicationService,
    private readonly audit: AuditService,
  ) {}

  // ---- the inbox -------------------------------------------------------------------------

  /** Whether replies can be read, and how the last look went. */
  async status(userId: string) {
    const [reader, sender, pending] = await Promise.all([
      this.prisma.connectedAccount.findFirst({
        where: { userId, status: 'CONNECTED', capabilities: { has: 'MAIL_READ' } },
        orderBy: { connectedAt: 'desc' },
        select: {
          id: true,
          provider: true,
          accountEmail: true,
          lastSyncedAt: true,
          lastError: true,
          lastErrorAt: true,
        },
      }),
      this.prisma.connectedAccount.findFirst({
        where: {
          userId,
          status: { in: ['CONNECTED', 'EXPIRED'] },
          capabilities: { has: 'MAIL_SEND' },
        },
        select: { provider: true, accountEmail: true, status: true },
      }),
      this.prisma.replySuggestion.count({ where: { userId, status: 'PENDING' } }),
    ]);
    // A read permission that was granted and has since been revoked shows as an expired one.
    const expired = reader
      ? null
      : await this.prisma.connectedAccount.findFirst({
          where: { userId, status: 'EXPIRED', capabilities: { has: 'MAIL_READ' } },
          select: { provider: true, accountEmail: true, lastError: true },
        });
    return {
      canRead: Boolean(reader),
      account: reader,
      /** Mail is connected for sending, so reading is one permission away. */
      sendAccount: sender,
      expired,
      pending,
    };
  }

  async list(userId: string, query: InboxQuery) {
    const rows = await this.prisma.emailMessage.findMany({
      where: { userId, direction: 'INBOUND' },
      orderBy: { sentAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        providerThreadId: true,
        subject: true,
        fromEmail: true,
        fromName: true,
        bodyPreview: true,
        sentAt: true,
        matchedBy: true,
        isDemo: true,
        company: { select: { id: true, name: true } },
        application: { select: { id: true, opportunity: { select: { title: true } } } },
        replySuggestions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            classification: true,
            status: true,
            ambiguous: true,
            confidence: true,
          },
        },
      },
    });

    // One row per conversation: its newest reply.
    const seen = new Set<string>();
    const threads = rows
      .filter((r) => (seen.has(r.providerThreadId) ? false : (seen.add(r.providerThreadId), true)))
      .map(({ replySuggestions, application, ...r }) => ({
        ...r,
        application: application
          ? { id: application.id, title: application.opportunity.title }
          : null,
        suggestion: replySuggestions[0] ?? null,
      }));

    const isInterview = (t: (typeof threads)[number]) =>
      t.suggestion?.classification === 'INTERVIEW' &&
      (t.suggestion.status === 'PENDING' || t.suggestion.status === 'CONFIRMED');
    const isReply = (t: (typeof threads)[number]) =>
      Boolean(t.suggestion) && t.suggestion?.classification !== 'OTHER';

    const counts = {
      all: threads.length,
      replies: threads.filter(isReply).length,
      interviews: threads.filter(isInterview).length,
      // Follow-ups waiting: the tab lists them from /follow-ups.
      followups: await this.prisma.followUp.count({ where: { userId, status: 'SCHEDULED' } }),
    };
    const shown =
      query.tab === 'replies'
        ? threads.filter(isReply)
        : query.tab === 'interviews'
          ? threads.filter(isInterview)
          : query.tab === 'followups'
            ? []
            : threads;
    return { tab: query.tab, counts, threads: shown };
  }

  /** One conversation, in order, with what ColdPrep thinks the newest reply is. */
  async thread(userId: string, messageId: string) {
    const message = await this.prisma.emailMessage.findFirst({
      where: { id: messageId, userId },
      select: { id: true, providerThreadId: true },
    });
    if (!message) throw new NotFoundError('That message');

    const messages = await this.prisma.emailMessage.findMany({
      where: { userId, providerThreadId: message.providerThreadId },
      orderBy: { sentAt: 'asc' },
      select: {
        id: true,
        direction: true,
        subject: true,
        fromEmail: true,
        fromName: true,
        toEmails: true,
        bodyText: true,
        sentAt: true,
        matchedBy: true,
        isDemo: true,
        applicationId: true,
        companyId: true,
        outreachId: true,
        replySuggestions: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            classification: true,
            confidence: true,
            rationale: true,
            evidence: true,
            suggestedStage: true,
            ambiguous: true,
            status: true,
            modelVersion: true,
            promptVersion: true,
            createdAt: true,
          },
        },
      },
    });

    const latestInbound = [...messages].reverse().find((m) => m.direction === 'INBOUND');
    const suggestion = latestInbound?.replySuggestions[0] ?? null;
    const applicationId = messages.find((m) => m.applicationId)?.applicationId ?? null;
    const companyId = messages.find((m) => m.companyId)?.companyId ?? null;

    const [application, company, candidates] = await Promise.all([
      applicationId
        ? this.prisma.application.findFirst({
            where: { id: applicationId, userId },
            select: { id: true, stage: true, opportunity: { select: { title: true } } },
          })
        : null,
      companyId
        ? this.prisma.company.findFirst({
            where: { id: companyId, userId },
            select: { id: true, name: true },
          })
        : null,
      // A reply that could not be matched to one application: the ones it could be.
      !applicationId && companyId
        ? this.prisma.application.findMany({
            where: { userId, isArchived: false, opportunity: { companyId } },
            select: { id: true, stage: true, opportunity: { select: { title: true } } },
            orderBy: { createdAt: 'desc' },
            take: 10,
          })
        : [],
    ]);

    return {
      id: message.id,
      subject: messages[0]?.subject ?? '',
      company,
      application: application
        ? { id: application.id, title: application.opportunity.title, stage: application.stage }
        : null,
      candidates: candidates.map((a) => ({
        id: a.id,
        title: a.opportunity.title,
        stage: a.stage,
      })),
      suggestion:
        suggestion && latestInbound ? { ...suggestion, messageId: latestInbound.id } : null,
      messages: messages.map(({ replySuggestions: _s, ...m }) => m),
    };
  }

  /** Every email on an application, oldest first (FR-035). */
  async applicationEmails(userId: string, applicationId: string) {
    await this.ownership.assertOwned('application', applicationId, userId, 'That application');
    const rows = await this.prisma.emailMessage.findMany({
      where: {
        userId,
        OR: [{ applicationId }, { outreach: { applicationId } }],
      },
      orderBy: { sentAt: 'asc' },
      select: {
        id: true,
        direction: true,
        providerThreadId: true,
        subject: true,
        fromEmail: true,
        fromName: true,
        toEmails: true,
        bodyText: true,
        sentAt: true,
        isDemo: true,
        replySuggestions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, classification: true, status: true, ambiguous: true },
        },
      },
    });
    return rows.map(({ replySuggestions, ...m }) => ({
      ...m,
      suggestion: replySuggestions[0] ?? null,
    }));
  }

  // ---- looking now -------------------------------------------------------------------------

  /** Queues a look at the inbox and returns a job id (NFR-002). */
  async sync(userId: string) {
    const account = await this.prisma.connectedAccount.findFirst({
      where: { userId, status: 'CONNECTED', capabilities: { has: 'MAIL_READ' } },
      select: { id: true },
    });
    if (!account) {
      throw new ValidationError(
        'ColdPrep cannot read your replies yet. Allow it in Settings, under Email Accounts.',
      );
    }
    return this.jobs.enqueue({
      queue: QUEUE_NAMES.mailSync,
      name: 'sync',
      userId,
      data: { accountId: account.id },
      progressMessage: 'Checking your inbox...',
    });
  }

  // ---- suggestions (FR-033, FR-034) ------------------------------------------------------

  /**
   * The student agrees with a suggestion. This is the one place an email changes an
   * application, and it records everything it does: the reply on the application's timeline,
   * the stage move as its own event, and an audit entry.
   */
  async confirm(userId: string, id: string, input: ConfirmSuggestionInput) {
    const suggestion = await this.prisma.replySuggestion.findFirst({
      where: { id, userId },
      include: {
        emailMessage: {
          select: {
            id: true,
            outreachId: true,
            applicationId: true,
            sentAt: true,
            receivedAt: true,
          },
        },
      },
    });
    if (!suggestion) throw new NotFoundError('That suggestion');
    if (suggestion.status !== 'PENDING') {
      throw new ConflictError('That suggestion has already been dealt with.');
    }
    const message = suggestion.emailMessage;

    let applicationId = message.applicationId;
    if (input.applicationId) {
      await this.ownership.assertOwned(
        'application',
        input.applicationId,
        userId,
        'That application',
      );
      applicationId = input.applicationId;
    }

    // An unclear one is never filled in for the student: they pick, or record it as a reply only.
    if (suggestion.ambiguous && !input.stage && !input.recordOnly) {
      throw new ValidationError(
        'This one needs your decision. Choose what it is, or record it as a reply with no change to the stage.',
      );
    }
    const stage: ApplicationStage | null = input.recordOnly
      ? null
      : (input.stage ?? suggestion.suggestedStage ?? null);
    if (stage && !applicationId) {
      throw new ValidationError('Choose which application this reply belongs to first.');
    }

    const when = message.receivedAt ?? message.sentAt;
    await this.prisma.$transaction(async (tx) => {
      await tx.replySuggestion.update({
        where: { id },
        data: { status: 'CONFIRMED', resolvedAt: new Date() },
      });
      if (applicationId && applicationId !== message.applicationId) {
        await tx.emailMessage.update({ where: { id: message.id }, data: { applicationId } });
      }
      if (message.outreachId) {
        await tx.outreach.updateMany({
          where: { id: message.outreachId, userId, status: 'SENT' },
          data: { status: 'REPLIED', repliedAt: when },
        });
      }
      if (applicationId) {
        await tx.applicationEvent.create({
          data: {
            userId,
            applicationId,
            type: 'REPLY_RECEIVED',
            summary: `Reply received: ${REPLY_LABELS[suggestion.classification].toLowerCase()}`,
            // Ids and a label, never the text of the email (NFR-013).
            metadata: { emailMessageId: message.id, classification: suggestion.classification },
            occurredAt: when,
            source: 'EMAIL_SYNC',
          },
        });
        await tx.application.update({
          where: { id: applicationId },
          data: { lastActivityAt: new Date() },
        });
      }
    });

    // The stage moves through the application's own rules, so history stays append-only
    // (NFR-015). Anything that would rewrite it is left to the student.
    let moved: ApplicationStage | null = null;
    let stageNote: string | null = null;
    if (stage && applicationId) {
      const application = await this.prisma.application.findFirst({
        where: { id: applicationId, userId },
        select: { stage: true },
      });
      if (application) {
        const plan = planStageChange(application.stage, stage);
        if (plan.kind === 'FORWARD' || plan.kind === 'EXIT') {
          await this.applications.changeStage(userId, applicationId, {
            toStage: stage,
            note: `From a reply: ${REPLY_LABELS[suggestion.classification].toLowerCase()}`,
            confirmCorrection: false,
          });
          moved = stage;
        } else {
          stageNote =
            plan.kind === 'NONE'
              ? 'The application was already at that stage.'
              : `The application is already ${STAGE_LABELS[application.stage].label.toLowerCase()}, so ColdPrep left its stage alone. You can change it on the application page.`;
        }
      }
    }

    await this.audit.record({
      userId,
      action: 'REPLY_SUGGESTION_RESOLVED',
      entityType: 'ReplySuggestion',
      entityId: id,
      metadata: {
        resolution: 'CONFIRMED',
        classification: suggestion.classification,
        stageMoved: moved,
      },
    });
    return { moved, stageNote };
  }

  async ignore(userId: string, id: string) {
    const suggestion = await this.prisma.replySuggestion.findFirst({
      where: { id, userId },
      select: { id: true, status: true, classification: true },
    });
    if (!suggestion) throw new NotFoundError('That suggestion');
    if (suggestion.status !== 'PENDING') {
      throw new ConflictError('That suggestion has already been dealt with.');
    }
    await this.prisma.replySuggestion.update({
      where: { id },
      data: { status: 'IGNORED', resolvedAt: new Date() },
    });
    await this.audit.record({
      userId,
      action: 'REPLY_SUGGESTION_RESOLVED',
      entityType: 'ReplySuggestion',
      entityId: id,
      metadata: { resolution: 'IGNORED', classification: suggestion.classification },
    });
    return { ok: true };
  }

  // ---- privacy (NFR-008) -------------------------------------------------------------------

  /** Deletes every reply ColdPrep has stored, and what was suggested from them. */
  async deleteSynced(userId: string) {
    const removed = await this.prisma.emailMessage.deleteMany({
      where: { userId, direction: 'INBOUND' },
    });
    await this.audit.record({
      userId,
      action: 'EMAIL_DATA_DELETED',
      entityType: 'EmailMessage',
      metadata: { messages: removed.count, reason: 'requested' },
    });
    return { deleted: removed.count };
  }
}
