import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SendConfirmationSigner, hashDraft, sendKey, isValidAddress } from '@coldprep/integrations';
import { addDraftVersion, cancelFollowUps, isStopped, loadDraftSource } from '@coldprep/db';
import {
  ATTACHMENT_KINDS,
  ATTACHMENT_TYPES_SENTENCE,
  ATTACH_MAX_TOTAL_BYTES,
  QUEUE_NAMES,
  SEND_CONFIRMATION_TTL_SECONDS,
  attachmentFileName,
  attachmentProblem,
  attachmentSendProblem,
  attachmentSignature,
  blocking,
  detectAttachmentKind,
  fileRisk,
  buildDraftContext,
  checkDraft,
  personalization,
  reasonText,
  sendLimitReason,
  type AttachmentKind,
  type DraftRequest,
  type SetRecipientInput,
  type UpdateDraftInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { OwnershipService } from '../common/ownership.service';
import { ScanService } from '../common/scan.service';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors';
import { env } from '../config/config.module';
import {
  OBJECT_STORAGE_PORT,
  type ObjectStoragePort,
} from '../profile/adapters/object-storage.port';

/** A send that never reported back is not left "sending" for ever. */
const STUCK_AFTER_MS = 10 * 60_000;

/**
 * Outreach drafts and sending (FR-024 to FR-027, FR-029, NFR-016).
 *
 * A draft is only ever a draft until the student confirms it. Sending takes two steps on
 * purpose (FR-026): `prepareSend` checks everything and hands back a confirmation tied to
 * the exact text on screen, and `send` accepts only that confirmation, only for that text,
 * and only for a few minutes. Writing a draft and sending one both run in the worker, so
 * a request here only validates and queues (NFR-002).
 */
@Injectable()
export class OutreachService {
  private readonly confirmations = new SendConfirmationSigner(env().ENCRYPTION_KEY);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly ownership: OwnershipService,
    private readonly scan: ScanService,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  async start(userId: string, input: DraftRequest) {
    if (input.outreachId) {
      await this.ownership.assertOwned('outreach', input.outreachId, userId, 'That draft');
      const row = await this.prisma.outreach.findFirst({
        where: { id: input.outreachId, userId },
        select: { followUpOfId: true },
      });
      // A follow-up is short and written to follow the email before it; writing it again as a
      // first email would undo that. It is edited by hand.
      if (row?.followUpOfId) {
        throw new ValidationError('A follow-up is edited by hand. Change its text and save it.');
      }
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

  async list(userId: string) {
    await this.releaseStuck(userId);
    const rows = await this.prisma.outreach.findMany({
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
    });
    return rows.map(({ drafts, ...row }) => ({ ...row, draft: drafts[0] ?? null }));
  }

  async get(userId: string, id: string) {
    await this.releaseStuck(userId);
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
        sentAt: true,
        lastError: true,
        guidance: true,
        updatedAt: true,
        followUpOfId: true,
        followUpOf: { select: { id: true, subject: true } },
        asFollowUp: {
          select: {
            id: true,
            status: true,
            sequenceNumber: true,
            scheduledAt: true,
            cancelReason: true,
          },
        },
        followUps: {
          orderBy: { sequenceNumber: 'asc' },
          select: {
            id: true,
            sequenceNumber: true,
            status: true,
            scheduledAt: true,
            cancelReason: true,
            followUpOutreachId: true,
          },
        },
        attachments: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, kind: true, fileName: true, mimeType: true, sizeBytes: true },
        },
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
        emailMessages: {
          orderBy: { sentAt: 'desc' },
          select: {
            id: true,
            provider: true,
            providerMessageId: true,
            providerThreadId: true,
            fromEmail: true,
            toEmails: true,
            subject: true,
            sentAt: true,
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
      guidance: outreach.guidance,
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

    // The visible send history (FR-029): every attempt, and what it came to.
    const attempts = await this.prisma.auditEvent.findMany({
      where: {
        userId,
        entityType: 'Outreach',
        entityId: id,
        action: { in: ['EMAIL_SENT', 'EMAIL_SEND_FAILED'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, action: true, createdAt: true, metadata: true },
    });

    const stopped = await isStopped(this.prisma, userId, outreach.contact?.email ?? null);
    const send = await this.sendReadiness(userId, outreach, issues, stopped);
    // The resumes that can be attached with one click.
    const resumes = await this.prisma.resume.findMany({
      where: { userId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, label: true, fileName: true, sizeBytes: true, isPrimary: true },
    });
    const { drafts, emailMessages, ...rest } = outreach;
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
      resumes,
      /** The student asked ColdPrep to stop contacting the recipient (SRS 7). */
      stopped,
      context,
      panel,
      issues,
      /** The recipient's address, which a send needs (FR-027). */
      recipientHasEmail: Boolean(outreach.contact?.email && isValidAddress(outreach.contact.email)),
      send,
      messages: emailMessages,
      attempts: attempts.map((a) => ({
        id: a.id,
        outcome: a.action === 'EMAIL_SENT' ? 'SENT' : 'FAILED',
        at: a.createdAt,
        mayHaveSent: Boolean((a.metadata as { mayHaveSent?: boolean } | null)?.mayHaveSent),
      })),
    };
  }

  // ---- sending (FR-026, FR-027, FR-029) -------------------------------------------------

  /** Whether this draft could be sent now, and if not, why, in a sentence. */
  private async sendReadiness(
    userId: string,
    outreach: {
      id: string;
      status: string;
      contact: { email: string | null } | null;
      attachments: { sizeBytes: number }[];
      asFollowUp: { status: string; cancelReason: string | null } | null;
    },
    issues: ReturnType<typeof checkDraft>,
    stopped: boolean,
  ): Promise<{
    available: boolean;
    reason: string | null;
    account: { email: string; provider: string } | null;
  }> {
    const account = await this.mailAccount(userId);
    const accountInfo = account
      ? { email: account.accountEmail, provider: account.provider }
      : null;
    if (outreach.status === 'SENT' || outreach.status === 'REPLIED') {
      return { available: false, reason: 'This email has been sent.', account: accountInfo };
    }
    if (outreach.status === 'QUEUED') {
      return { available: false, reason: 'This email is being sent.', account: accountInfo };
    }
    if (stopped) {
      return {
        available: false,
        reason:
          'You asked ColdPrep to stop contacting this person, so nothing is sent to them. You can allow it again in Settings.',
        account: accountInfo,
      };
    }
    if (outreach.asFollowUp && outreach.asFollowUp.status !== 'SCHEDULED') {
      return {
        available: false,
        reason: `This follow-up was cancelled. ${reasonText(outreach.asFollowUp.cancelReason)}`,
        account: accountInfo,
      };
    }
    if (!account) {
      return {
        available: false,
        reason:
          'Your email is not connected yet. Connect Gmail or Outlook in Settings to send. Until then, you can copy the message.',
        account: null,
      };
    }
    if (!outreach.contact?.email || !isValidAddress(outreach.contact.email)) {
      return {
        available: false,
        reason:
          'The recipient has no email address yet. Add one to the contact on the company page.',
        account: accountInfo,
      };
    }
    const fix = blocking(issues);
    if (fix.length > 0) {
      return {
        available: false,
        reason: `Fix before sending: ${fix[0]?.message}`,
        account: accountInfo,
      };
    }
    const files = attachmentSendProblem(outreach.attachments, account.provider);
    if (files) return { available: false, reason: files, account: accountInfo };
    const limit = sendLimitReason(await this.recentSends(userId));
    if (limit) return { available: false, reason: limit, account: accountInfo };
    return { available: true, reason: null, account: accountInfo };
  }

  private mailAccount(userId: string) {
    return this.prisma.connectedAccount.findFirst({
      where: { userId, status: 'CONNECTED', capabilities: { has: 'MAIL_SEND' } },
      orderBy: { connectedAt: 'desc' },
    });
  }

  /** Emails sent or on their way in the last day and the last minute. */
  private async recentSends(userId: string) {
    const now = Date.now();
    const count = (ms: number) =>
      this.prisma.outreach.count({
        where: {
          userId,
          OR: [
            { sentAt: { gte: new Date(now - ms) } },
            { status: 'QUEUED', updatedAt: { gte: new Date(now - ms) } },
          ],
        },
      });
    const [sentToday, sentLastMinute] = await Promise.all([count(86_400_000), count(60_000)]);
    return { sentToday, sentLastMinute };
  }

  /**
   * Step one of a send: check everything, and say what is about to happen. The returned
   * token is the student's confirmation to give, good only for this recipient, subject and
   * text, and only for a few minutes.
   */
  async prepareSend(userId: string, id: string) {
    const detail = await this.get(userId, id);
    if (!detail.draft) throw new ValidationError('There is nothing to send yet.');
    if (!detail.send.available)
      throw new ValidationError(detail.send.reason ?? 'That cannot be sent.');
    const to = detail.contact?.email as string;
    const hash = hashDraft(
      to,
      detail.draft.subject,
      detail.draft.body,
      attachmentSignature(detail.attachments),
    );

    const previous = await this.prisma.emailMessage.findMany({
      where: { userId, direction: 'OUTBOUND', toEmails: { has: to } },
      orderBy: { sentAt: 'desc' },
      take: 3,
      select: { sentAt: true, subject: true },
    });

    return {
      token: this.confirmations.sign(
        { uid: userId, outreachId: id, version: detail.draft.version, hash },
        SEND_CONFIRMATION_TTL_SECONDS * 1000,
      ),
      expiresInSeconds: SEND_CONFIRMATION_TTL_SECONDS,
      from: detail.send.account,
      to: { name: detail.contact?.name ?? null, email: to },
      subject: detail.draft.subject,
      version: detail.draft.version,
      /** What goes with it, so the confirmation names every file. */
      attachments: detail.attachments.map(({ id: fileId, fileName, sizeBytes }) => ({
        id: fileId,
        fileName,
        sizeBytes,
      })),
      /** Earlier emails to the same address, so a repeat is a choice and not a surprise. */
      previous,
      checks: detail.issues,
    };
  }

  /**
   * Step two: accept the confirmation and queue the send. Nothing is sent here; the worker
   * sends, and records what happened.
   */
  async send(userId: string, id: string, token: string) {
    const claims = this.confirmations.verify(token);
    if (!claims || claims.uid !== userId || claims.outreachId !== id) {
      throw new ConflictError(
        'That confirmation is not valid any more. Read the email and confirm again.',
      );
    }

    const detail = await this.get(userId, id);
    const draft = detail.draft;
    if (!draft) throw new ValidationError('There is nothing to send yet.');
    // The text has to be what the student confirmed, word for word.
    const to = detail.contact?.email ?? '';
    if (
      draft.version !== claims.version ||
      hashDraft(to, draft.subject, draft.body, attachmentSignature(detail.attachments)) !==
        claims.hash
    ) {
      throw new ConflictError(
        'The email changed after you confirmed it, including its attachments. Read it again and confirm.',
      );
    }
    if (!detail.send.available)
      throw new ValidationError(detail.send.reason ?? 'That cannot be sent.');
    const account = await this.mailAccount(userId);
    if (!account) throw new ValidationError('Your email is not connected yet.');

    const idempotencyKey = sendKey(id, draft.version, claims.hash);

    // Claim it: only one request can move a draft to "sending", so a double click or a
    // replayed request finds it already taken.
    const claimed = await this.prisma.outreach.updateMany({
      where: { id, userId, status: { in: ['DRAFT', 'DELIVERY_FAILED'] } },
      data: {
        status: 'QUEUED',
        sendIdempotencyKey: idempotencyKey,
        connectedAccountId: account.id,
        lastError: null,
      },
    });
    if (claimed.count === 0) {
      throw new ConflictError('That email is already being sent, or has been sent.');
    }

    try {
      return await this.jobs.enqueue({
        queue: QUEUE_NAMES.mailSend,
        name: 'mail-send',
        userId,
        data: { outreachId: id, idempotencyKey },
        idempotencyKey,
        progressMessage: 'Sending your email...',
      });
    } catch (error) {
      // Not queued, so not sent, and back to a draft the student can send again.
      await this.prisma.outreach.update({
        where: { id },
        data: { status: 'DRAFT', sendIdempotencyKey: null },
      });
      throw error;
    }
  }

  /**
   * A send that was accepted and never reported back (the worker stopped mid-way) is not
   * left "sending" for ever. It becomes a failure that says it cannot be confirmed, never a
   * success, and the student is told to look before trying again.
   */
  private async releaseStuck(userId: string): Promise<void> {
    await this.prisma.outreach.updateMany({
      where: {
        userId,
        status: 'QUEUED',
        updatedAt: { lt: new Date(Date.now() - STUCK_AFTER_MS) },
      },
      data: {
        status: 'DELIVERY_FAILED',
        sendIdempotencyKey: null,
        lastError:
          'ColdPrep could not confirm whether this email was sent. Check your Sent folder before trying again.',
      },
    });
  }

  // ---- editing (FR-025) -----------------------------------------------------------------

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
    // Discarding a follow-up's draft means the student does not want that follow-up: it is
    // cancelled, so the next sweep does not write it again.
    await cancelFollowUps(this.prisma, { userId, followUpOutreachId: id }, 'DISCARDED');
    // Files uploaded for this email go with it. A resume attached by reference stays the resume's.
    const owned = await this.prisma.outreachAttachment.findMany({
      where: { outreachId: id, userId, ownsFile: true },
      select: { storageKey: true },
    });
    await this.prisma.outreach.delete({ where: { id } });
    await Promise.all(owned.map((f) => this.storage.delete(f.storageKey).catch(() => undefined)));
  }

  // ---- attachments (FR-024) ------------------------------------------------------------

  private attachmentRows(userId: string, outreachId: string) {
    return this.prisma.outreachAttachment.findMany({
      where: { outreachId, userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, kind: true, fileName: true, mimeType: true, sizeBytes: true },
    });
  }

  /**
   * A file from the student's computer. Its own leading bytes decide what it is, never the
   * name or the type the browser declared, so a renamed program is refused (SRS 7).
   */
  async addFile(userId: string, id: string, file: { buffer: Buffer; originalname: string }) {
    await this.assertDraftOwned(userId, id);
    if (file.buffer.length > ATTACH_MAX_TOTAL_BYTES) {
      throw new ValidationError(
        `That file is too large. Attachments can be ${ATTACH_MAX_TOTAL_BYTES / 1024 / 1024} MB in total.`,
      );
    }
    const kind = detectAttachmentKind(file.buffer);
    if (!kind) {
      throw new ValidationError(
        `That kind of file cannot be attached. Use ${ATTACHMENT_TYPES_SENTENCE}.`,
      );
    }
    const risk = fileRisk(file.buffer, kind);
    if (risk) throw new ValidationError(risk);
    const fileName = attachmentFileName(file.originalname, kind);
    const problem = attachmentProblem(await this.attachmentRows(userId, id), {
      fileName,
      sizeBytes: file.buffer.length,
    });
    if (problem) throw new ValidationError(problem);
    const scanStatus = await this.scan.check(file.buffer);

    const { mimeType, extension } = ATTACHMENT_KINDS[kind];
    // Prefixed with the owner id, so keys are unguessable and a listing cannot cross accounts.
    const key = `attachments/${userId}/${randomUUID()}.${extension}`;
    await this.storage.put({ key, body: file.buffer, contentType: mimeType });
    try {
      await this.prisma.outreachAttachment.create({
        data: {
          userId,
          outreachId: id,
          kind: 'FILE',
          fileName,
          mimeType,
          sizeBytes: file.buffer.length,
          storageKey: key,
          ownsFile: true,
          scanStatus,
        },
      });
    } catch (error) {
      await this.storage.delete(key).catch(() => undefined);
      throw error;
    }
    return this.attachmentRows(userId, id);
  }

  /** The student's resume, attached by reference: the file stays the resume's. */
  async addResume(userId: string, id: string, resumeId?: string) {
    await this.assertDraftOwned(userId, id);
    const resume = resumeId
      ? await this.prisma.resume.findFirst({ where: { id: resumeId, userId } })
      : await this.prisma.resume.findFirst({
          where: { userId },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
        });
    if (!resume) {
      throw resumeId
        ? new NotFoundError('That resume')
        : new ValidationError(
            'You have not uploaded a resume yet. Add one in your profile, or attach a file instead.',
          );
    }
    const kind: AttachmentKind = resume.mimeType === ATTACHMENT_KINDS.pdf.mimeType ? 'pdf' : 'docx';
    const fileName = attachmentFileName(resume.fileName, kind);
    const problem = attachmentProblem(await this.attachmentRows(userId, id), {
      fileName,
      sizeBytes: resume.sizeBytes,
    });
    if (problem) throw new ValidationError(problem);
    await this.prisma.outreachAttachment.create({
      data: {
        userId,
        outreachId: id,
        kind: 'RESUME',
        fileName,
        mimeType: resume.mimeType,
        sizeBytes: resume.sizeBytes,
        storageKey: resume.storageKey,
        ownsFile: false,
      },
    });
    return this.attachmentRows(userId, id);
  }

  async removeAttachment(userId: string, id: string, attachmentId: string) {
    await this.assertDraftOwned(userId, id);
    const row = await this.prisma.outreachAttachment.findFirst({
      where: { id: attachmentId, outreachId: id, userId },
    });
    if (!row) throw new NotFoundError('That attachment');
    await this.prisma.outreachAttachment.delete({ where: { id: row.id } });
    if (row.ownsFile) await this.storage.delete(row.storageKey).catch(() => undefined);
    return this.attachmentRows(userId, id);
  }

  /** A draft the student owns, and that has not gone anywhere. */
  private async assertDraftOwned(userId: string, id: string) {
    const outreach = await this.prisma.outreach.findFirst({
      where: { id, userId },
      select: { id: true, status: true, companyId: true },
    });
    if (!outreach) throw new NotFoundError('That draft');
    // A failed send is still the student's to edit and send again; one that went, or is going, is not.
    if (outreach.status !== 'DRAFT' && outreach.status !== 'DELIVERY_FAILED') {
      throw new ConflictError('That email has already gone out, so it cannot be edited here.');
    }
    return outreach;
  }
}
