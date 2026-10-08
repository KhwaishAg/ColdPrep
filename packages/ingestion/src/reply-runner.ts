import type { PrismaClient } from '@coldprep/db';
import { REPLY_CLASSIFICATION_V1, type LlmPort } from '@coldprep/ai';
import {
  CONFIDENCE_LOW,
  classifyReply,
  combineReadings,
  freshText,
  replyEvidenceHolds,
  type ReplyReading,
} from '@coldprep/shared';
import { callAudited } from './audited-llm';

export interface ReplyRunnerDeps {
  db: PrismaClient;
  /** Null when no model is configured: the rules read every reply on their own. */
  llm: LlmPort | null;
  modelName?: string;
}

export interface ClassifyResult {
  /** Suggestions made. */
  suggested: number;
  /** Of those, how many had a model's second opinion that was believed. */
  withModel: number;
  /** Replies that were an automatic reply or a delivery failure, closed without a question. */
  automatic: number;
}

/** The most of a reply that is shown to a model. */
const MODEL_CHARS = 6000;

/**
 * Turns new replies into suggestions (FR-033, FR-034, NFR-016).
 *
 * Plain rules read every reply first. A model, when one is on, gives a second opinion on
 * an email that is from a person, and its opinion only counts if the words it quotes are
 * really in the email. The two are put together, and where they disagree the result says so
 * and asks the student. Whatever comes out is a suggestion: nothing here changes an
 * application, and email text never decides what the program does.
 */
export class ReplyClassifierRunner {
  constructor(private readonly deps: ReplyRunnerDeps) {}

  async classify(args: {
    userId: string;
    /** Only these replies; left out, every reply that has no suggestion yet. */
    messageIds?: readonly string[];
    queueJobId?: string | null;
  }): Promise<ClassifyResult> {
    const { db } = this.deps;
    const { userId } = args;
    const messages = await db.emailMessage.findMany({
      where: {
        userId,
        direction: 'INBOUND',
        replySuggestions: { none: {} },
        ...(args.messageIds ? { id: { in: [...args.messageIds] } } : {}),
      },
      orderBy: { sentAt: 'asc' },
      take: 100,
      select: {
        id: true,
        subject: true,
        fromEmail: true,
        bodyText: true,
        providerThreadId: true,
        sentAt: true,
        companyId: true,
      },
    });
    const profile = await db.studentProfile.findUnique({
      where: { userId },
      select: { aiEnabled: true },
    });
    const modelOn =
      Boolean(this.deps.llm?.isConfigured()) &&
      profile?.aiEnabled !== false &&
      Boolean(this.deps.llm);

    const result: ClassifyResult = { suggested: 0, withModel: 0, automatic: 0 };
    for (const m of messages) {
      const body = m.bodyText ?? '';
      const rules = classifyReply({ subject: m.subject ?? '', body, fromEmail: m.fromEmail });

      let reading: ReplyReading = rules;
      let usedModel = false;
      if (modelOn && rules.kind === 'REPLY') {
        const second = await this.secondOpinion(userId, m, body, args.queueJobId);
        if (second) {
          reading = combineReadings(rules, second, freshText(body));
          usedModel = true;
        }
      }

      const closed = reading.kind !== 'REPLY';
      await db.$transaction(async (tx) => {
        // A newer reply in the same conversation replaces an earlier question about it.
        await tx.replySuggestion.updateMany({
          where: {
            userId,
            status: 'PENDING',
            emailMessage: { providerThreadId: m.providerThreadId, sentAt: { lt: m.sentAt } },
          },
          data: { status: 'SUPERSEDED', resolvedAt: new Date() },
        });
        await tx.replySuggestion.create({
          data: {
            userId,
            emailMessageId: m.id,
            classification: reading.classification,
            confidence: reading.confidence,
            rationale: reading.rationale,
            evidence: reading.evidence,
            suggestedStage: reading.stage,
            ambiguous: reading.ambiguous || reading.confidence < CONFIDENCE_LOW,
            // An automatic reply or a delivery failure has nothing to confirm.
            status: closed ? 'IGNORED' : 'PENDING',
            resolvedAt: closed ? new Date() : null,
            modelVersion: usedModel ? (this.deps.modelName ?? 'model') : 'rules@1',
            promptVersion: usedModel
              ? `${REPLY_CLASSIFICATION_V1.id}@${REPLY_CLASSIFICATION_V1.version}`
              : null,
          },
        });
      });
      result.suggested += 1;
      if (usedModel) result.withModel += 1;
      if (closed) result.automatic += 1;
    }
    return result;
  }

  /** A model's reading of one reply, or null when it did not answer or could not back itself up. */
  private async secondOpinion(
    userId: string,
    m: { id: string; subject: string | null },
    body: string,
    queueJobId?: string | null,
  ) {
    const { db, llm } = this.deps;
    if (!llm) return null;
    const text = freshText(body).slice(0, MODEL_CHARS);
    try {
      const { output } = await callAudited({
        db,
        llm,
        modelName: this.deps.modelName ?? 'unknown',
        userId,
        queueJobId,
        kind: 'REPLY_CLASSIFICATION',
        prompt: REPLY_CLASSIFICATION_V1,
        subject: { type: 'EmailMessage', id: m.id },
        untrusted: [
          {
            label: 'the email the student received',
            text: `Subject: ${m.subject ?? ''}\n\n${text}`,
          },
        ],
      });
      // Believed only if it points at words that are really there.
      if (!output.evidence || !replyEvidenceHolds(output.evidence, m.subject ?? '', body)) {
        return null;
      }
      return {
        classification: output.classification,
        confidence: output.confidence,
        rationale: output.rationale,
        evidence: output.evidence,
      };
    } catch {
      // The rules stand on their own.
      return null;
    }
  }
}
