import type { PrismaClient } from '@coldprep/db';
import {
  addDraftVersion,
  createOutreachWithDraft,
  loadDraftSource,
  type DraftTarget,
} from '@coldprep/db';
import { EMAIL_DRAFT_V2, draftWithModel, type LlmPort } from '@coldprep/ai';
import {
  DRAFT_ENGINE_VERSION,
  blocking,
  buildDraftContext,
  checkDraft,
  templateDraft,
  type DraftRequest,
} from '@coldprep/shared';
import { AuditedLlm } from './audited-llm';

/** A sentence for the student. Carried to the job record unchanged, and not worth retrying. */
export class DraftError extends Error {
  readonly retryable = false;
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = 'DraftError';
  }
}

export interface DraftRunnerDeps {
  db: PrismaClient;
  /** Null when no model is configured: the plain draft is written from the facts. */
  llm: LlmPort | null;
  modelName?: string;
}

export interface DraftContextArgs {
  userId: string;
  queueJobId?: string | null;
  progress?(percent: number, message: string): Promise<void>;
}

export interface DraftOutcome {
  outreachId: string;
  /** Whether a model wrote it, or the plain draft from the facts did. */
  writtenBy: 'AI' | 'FACTS';
  message: string;
  notes: string[];
}

/**
 * Writes a cold-email draft (FR-024, SRS 11, NFR-016).
 *
 * A draft is stored for the student to read, edit and approve; nothing here sends
 * anything (FR-026). The model is optional. When it is off, unavailable, or its draft
 * does not pass the checks after one correction, the draft is the plain one written
 * from the same facts and is not labelled as AI, because no model wrote it.
 */
export class DraftRunner {
  constructor(private readonly deps: DraftRunnerDeps) {}

  async run(request: DraftRequest, ctx: DraftContextArgs): Promise<DraftOutcome> {
    const { db } = this.deps;
    const say = (p: number, m: string) => ctx.progress?.(p, m) ?? Promise.resolve();

    // A new version of an existing draft keeps its recipient and role.
    let existing: { id: string; target: DraftTarget; guidance: string | null } | null = null;
    if (request.outreachId) {
      const row = await db.outreach.findFirst({
        where: { id: request.outreachId, userId: ctx.userId },
        select: { id: true, companyId: true, opportunityId: true, contactId: true, guidance: true },
      });
      if (!row?.companyId) throw new DraftError('That draft is not here any more.');
      existing = {
        id: row.id,
        target: {
          companyId: row.companyId,
          opportunityId: row.opportunityId,
          contactId: row.contactId,
        },
        guidance: row.guidance,
      };
    }

    // The student's note: a new one replaces the last, an empty one clears it, and with none
    // given the draft keeps the note it already had.
    const guidance = request.guidance !== undefined ? request.guidance : (existing?.guidance ?? '');

    await say(15, 'Gathering what you have to say...');
    const loaded = await loadDraftSource(db, ctx.userId, {
      opportunityId: existing?.target.opportunityId ?? request.opportunityId,
      companyId: existing?.target.companyId ?? request.companyId,
      contactId: existing ? existing.target.contactId : request.contactId,
      guidance,
    });
    if (!loaded.ok) {
      throw new DraftError(
        loaded.reason === 'CONTACT_MISMATCH'
          ? 'That contact is not at this company.'
          : 'That company or role is not here any more.',
      );
    }

    const context = buildDraftContext(loaded.source);
    const profile = await db.studentProfile.findUnique({
      where: { userId: ctx.userId },
      select: { aiEnabled: true },
    });
    const aiOn =
      request.useAi && Boolean(this.deps.llm?.isConfigured()) && profile?.aiEnabled !== false;
    const notes: string[] = [];

    let subject = '';
    let body = '';
    let usedFacts: string[] = [];
    let writtenBy: 'AI' | 'FACTS' = 'FACTS';

    if (aiOn && this.deps.llm) {
      await say(45, 'Writing a first draft from your profile...');
      const modelName = this.deps.modelName ?? 'unknown';
      const llm = new AuditedLlm(this.deps.llm, {
        db,
        modelName,
        userId: ctx.userId,
        queueJobId: ctx.queueJobId,
        subject: { type: 'Company', id: loaded.target.companyId },
      });
      try {
        await say(65, 'Checking every claim against your profile...');
        const attempt = await draftWithModel(llm, context);
        if (attempt.draft) {
          subject = attempt.draft.subject;
          body = attempt.draft.body;
          usedFacts = attempt.draft.usedFacts;
          writtenBy = 'AI';
          if (attempt.attempts > 1) {
            notes.push(
              'The first AI draft went beyond your profile, so it was corrected and checked again.',
            );
          }
        } else {
          notes.push(
            'The AI’s draft kept adding details that are not in your profile, so a plain draft was written from your profile instead.',
          );
        }
      } catch {
        notes.push(
          'The AI service did not answer, so a plain draft was written from your profile instead.',
        );
      }
    }

    if (writtenBy === 'FACTS') {
      const plain = templateDraft(context);
      subject = plain.subject;
      body = plain.body;
      usedFacts = plain.usedFacts;
    }

    // Belt and braces: whatever is stored has passed, and says so if it did not.
    const problems = blocking(checkDraft({ subject, body }, context, usedFacts));
    if (problems.length > 0) {
      throw new DraftError(
        'That draft could not be written safely. Try again after updating your profile.',
      );
    }

    await say(90, 'Saving the draft...');
    const save = {
      userId: ctx.userId,
      subject,
      body,
      isAiGenerated: writtenBy === 'AI',
      promptVersion: writtenBy === 'AI' ? `${EMAIL_DRAFT_V2.id}@${EMAIL_DRAFT_V2.version}` : null,
      modelVersion:
        writtenBy === 'AI'
          ? `${DRAFT_ENGINE_VERSION}+${this.deps.modelName ?? 'model'}`
          : DRAFT_ENGINE_VERSION,
      groundingRefs: usedFacts,
      ...(request.guidance !== undefined || !existing ? { guidance } : {}),
    };
    let outreachId: string;
    if (existing) {
      await addDraftVersion(db, existing.id, save);
      outreachId = existing.id;
    } else {
      outreachId = (await createOutreachWithDraft(db, loaded.target, save)).id;
    }

    return {
      outreachId,
      writtenBy,
      message:
        writtenBy === 'AI'
          ? 'Your draft is ready to read and edit.'
          : 'A plain draft is ready to read and edit.',
      notes,
    };
  }
}
