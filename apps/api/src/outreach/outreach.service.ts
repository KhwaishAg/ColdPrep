import { Injectable } from '@nestjs/common';
import { addDraftVersion, loadDraftSource } from '@coldprep/db';
import {
  QUEUE_NAMES,
  buildDraftContext,
  checkDraft,
  personalization,
  type DraftRequest,
  type SetRecipientInput,
  type UpdateDraftInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { OwnershipService } from '../common/ownership.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';

/** Why a draft cannot be sent from here yet. Sending is connected in step 4.1. */
const SEND_BLOCKED =
  'Sending needs your email connected, and that arrives in the next step. Until then, copy the message or save the draft.';

/**
 * Outreach drafts (FR-024, FR-025, FR-026, NFR-016).
 *
 * A draft is only ever a draft here: nothing in this service sends, and a send will
 * need the student's confirmation immediately beforehand (FR-026). Writing one may
 * involve a model, so a request only validates and queues (NFR-002). Reading a draft
 * checks it live against the facts, so an edit is judged by what it says now.
 */
@Injectable()
export class OutreachService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly ownership: OwnershipService,
  ) {}

  async start(userId: string, input: DraftRequest) {
    if (input.outreachId) {
      await this.ownership.assertOwned('outreach', input.outreachId, userId, 'That draft');
    }
    if (input.opportunityId) {
      await this.ownership.assertOwned('opportunity', input.opportunityId, userId, 'That role');
    }
    if (input.companyId) {
      await this.ownership.assertOwned('company', input.companyId, userId, 'That company');
    }
    if (input.contactId) {
      await this.ownership.assertOwned('contact', input.contactId, userId, 'That contact');
    }
    return this.jobs.enqueue({
      queue: QUEUE_NAMES.ai,
      name: 'email-draft',
      userId,
      data: { kind: 'EMAIL_DRAFT', request: input },
      progressMessage: 'Gathering what you have to say...',
    });
  }

  list(userId: string) {
    return this.prisma.outreach
      .findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        take: 100,
        select: {
          id: true,
          status: true,
          subject: true,
          updatedAt: true,
          sentAt: true,
          isDemo: true,
          company: { select: { id: true, name: true, logoUrl: true } },
          contact: { select: { id: true, name: true } },
          opportunity: { select: { id: true, title: true } },
          drafts: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { version: true, isAiGenerated: true, editedByUserAt: true },
          },
        },
      })
      .then((rows) =>
        rows.map(({ drafts, ...row }) => ({
          ...row,
          draft: drafts[0] ?? null,
        })),
      );
  }

  async get(userId: string, id: string) {
    const outreach = await this.prisma.outreach.findFirst({
      where: { id, userId },
      select: {
        id: true,
        status: true,
        subject: true,
        isDemo: true,
        companyId: true,
        opportunityId: true,
        contactId: true,
        updatedAt: true,
        company: { select: { id: true, name: true, logoUrl: true, domain: true } },
        contact: { select: { id: true, name: true, role: true, email: true } },
        opportunity: { select: { id: true, title: true, type: true, location: true } },
        drafts: {
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            subject: true,
            body: true,
            isAiGenerated: true,
            promptVersion: true,
            modelVersion: true,
            groundingRefs: true,
            editedByUserAt: true,
            createdAt: true,
          },
        },
      },
    });
    if (!outreach || !outreach.companyId) throw new NotFoundError('That draft');

    const current = outreach.drafts[0];
    const loaded = await loadDraftSource(this.prisma, userId, {
      opportunityId: outreach.opportunityId,
      companyId: outreach.companyId,
      contactId: outreach.contactId,
    });

    const contacts = await this.prisma.contact.findMany({
      where: { userId, companyId: outreach.companyId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, role: true, email: true },
    });

    let context: ReturnType<typeof buildDraftContext> | null = null;
    let panel = null;
    let issues: ReturnType<typeof checkDraft> = [];
    if (loaded.ok) {
      context = buildDraftContext(loaded.source);
      if (current) {
        panel = personalization(context, current);
        issues = checkDraft(current, context);
      }
    }

    const { drafts, ...rest } = outreach;
    return {
      ...rest,
      draft: current ?? null,
      versions: drafts.map(
        ({ id: versionId, version, isAiGenerated, editedByUserAt, createdAt }) => ({
          id: versionId,
          version,
          isAiGenerated,
          editedByUserAt,
          createdAt,
        }),
      ),
      contacts,
      context,
      panel,
      issues,
      /** The recipient's address, which a send will need (FR-027). */
      recipientHasEmail: Boolean(outreach.contact?.email),
      send: { available: false, reason: SEND_BLOCKED },
    };
  }

  async saveDraft(userId: string, id: string, input: UpdateDraftInput) {
    const outreach = await this.assertDraftOwned(userId, id);
    const latest = await this.prisma.emailDraft.findFirst({
      where: { outreachId: outreach.id, userId },
      orderBy: { version: 'desc' },
    });
    // Saving what is already there changes nothing, so there is no new version to keep.
    if (latest && latest.subject === input.subject.trim() && latest.body === input.body) {
      return latest;
    }
    return addDraftVersion(this.prisma, outreach.id, {
      userId,
      subject: input.subject.trim(),
      body: input.body,
      // The student wrote this version, so it is no longer labelled as a model's.
      isAiGenerated: false,
      editedByUser: true,
      groundingRefs: Array.isArray(latest?.groundingRefs) ? (latest.groundingRefs as string[]) : [],
      modelVersion: latest?.modelVersion ?? null,
    });
  }

  async restore(userId: string, id: string, version: number) {
    const outreach = await this.assertDraftOwned(userId, id);
    const from = await this.prisma.emailDraft.findFirst({
      where: { outreachId: outreach.id, userId, version },
    });
    if (!from) throw new NotFoundError('That version');
    return addDraftVersion(this.prisma, outreach.id, {
      userId,
      subject: from.subject,
      body: from.body,
      // Bringing an old version back does not make it the student's own writing.
      isAiGenerated: from.isAiGenerated,
      editedByUser: Boolean(from.editedByUserAt),
      groundingRefs: Array.isArray(from.groundingRefs) ? (from.groundingRefs as string[]) : [],
      promptVersion: from.promptVersion,
      modelVersion: from.modelVersion,
    });
  }

  async setRecipient(userId: string, id: string, input: SetRecipientInput) {
    const outreach = await this.assertDraftOwned(userId, id);
    if (input.contactId) {
      await this.ownership.assertOwned('contact', input.contactId, userId, 'That contact');
      const contact = await this.prisma.contact.findFirst({
        where: { id: input.contactId, userId },
        select: { companyId: true },
      });
      if (contact?.companyId !== outreach.companyId) {
        throw new ValidationError('That contact is not at this company.');
      }
    }
    await this.prisma.outreach.update({ where: { id }, data: { contactId: input.contactId } });
    return this.get(userId, id);
  }

  async remove(userId: string, id: string) {
    await this.assertDraftOwned(userId, id);
    await this.prisma.outreach.delete({ where: { id } });
  }

  /** A draft the student owns, and that has not gone anywhere. */
  private async assertDraftOwned(userId: string, id: string) {
    const outreach = await this.prisma.outreach.findFirst({
      where: { id, userId },
      select: { id: true, status: true, companyId: true },
    });
    if (!outreach) throw new NotFoundError('That draft');
    if (outreach.status !== 'DRAFT') {
      throw new ConflictError('That email has already gone out, so it cannot be edited here.');
    }
    return outreach;
  }
}
