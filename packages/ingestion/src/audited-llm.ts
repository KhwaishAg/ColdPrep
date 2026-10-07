import type { PrismaClient } from '@coldprep/db';
import {
  LlmError,
  type LlmPort,
  type LlmRequest,
  type LlmResponse,
  type PromptDefinition,
} from '@coldprep/ai';
import type { GroundingFact, UntrustedContext } from '@coldprep/ai';
import type { AIJobKind } from '@coldprep/shared';

/**
 * One model call with its audit row (SRS 6.4).
 *
 * Provider, model, prompt id and version, digest, token counts, latency and
 * outcome are written to `AIJob`, so any stored AI output can be traced to the
 * prompt that produced it. The prompt text itself is not stored (NFR-009), and a
 * failure is recorded as a sentence, never a provider payload (NFR-013).
 */
export async function callAudited<T>(args: {
  db: PrismaClient;
  llm: LlmPort;
  modelName: string;
  userId: string;
  queueJobId?: string | null;
  kind: AIJobKind;
  prompt: PromptDefinition<T>;
  subject: { type: string; id: string };
  grounding?: readonly GroundingFact[];
  untrusted?: readonly UntrustedContext[];
}): Promise<{ output: T; promptVersion: string }> {
  const promptVersion = `${args.prompt.id}@${args.prompt.version}`;
  const row = await args.db.aIJob.create({
    data: {
      userId: args.userId,
      kind: args.kind,
      status: 'RUNNING',
      provider: args.llm.provider,
      model: args.modelName,
      promptVersion,
      queueJobId: args.queueJobId ?? null,
      subjectType: args.subject.type,
      subjectId: args.subject.id,
      startedAt: new Date(),
    },
  });
  try {
    const result = await args.llm.complete({
      kind: args.kind,
      promptId: args.prompt.id,
      promptVersion: args.prompt.version,
      variables: {},
      grounding: args.grounding ?? [],
      untrustedContext: args.untrusted ?? [],
      outputSchema: args.prompt.outputSchema,
    });
    await args.db.aIJob.update({
      where: { id: row.id },
      data: {
        status: 'SUCCEEDED',
        promptDigest: result.meta.promptDigest,
        inputTokens: result.meta.inputTokens,
        outputTokens: result.meta.outputTokens,
        latencyMs: result.meta.latencyMs,
        attempts: result.meta.attempts,
        finishedAt: new Date(),
      },
    });
    return { output: result.output, promptVersion };
  } catch (error) {
    await args.db.aIJob.update({
      where: { id: row.id },
      data: {
        status: 'FAILED',
        failureReason: error instanceof LlmError ? error.userMessage : 'That did not finish.',
        finishedAt: new Date(),
      },
    });
    if (error instanceof LlmError) {
      throw Object.assign(new Error(error.userMessage), {
        userMessage: error.userMessage,
        retryable: error.retryable,
      });
    }
    throw error;
  }
}

/**
 * A model whose every call leaves an audit row (SRS 6.4), so code that makes several
 * calls (a draft and its one correction) does not have to remember to record each.
 */
export class AuditedLlm implements LlmPort {
  constructor(
    private readonly inner: LlmPort,
    private readonly ctx: {
      db: PrismaClient;
      modelName: string;
      userId: string;
      queueJobId?: string | null;
      subject: { type: string; id: string };
    },
  ) {}

  get provider(): string {
    return this.inner.provider;
  }

  isConfigured(): boolean {
    return this.inner.isConfigured();
  }

  async complete<T>(request: LlmRequest<T>): Promise<LlmResponse<T>> {
    const { db, userId, queueJobId, subject, modelName } = this.ctx;
    const row = await db.aIJob.create({
      data: {
        userId,
        kind: request.kind,
        status: 'RUNNING',
        provider: this.inner.provider,
        model: modelName,
        promptVersion: `${request.promptId}@${request.promptVersion}`,
        queueJobId: queueJobId ?? null,
        subjectType: subject.type,
        subjectId: subject.id,
        startedAt: new Date(),
      },
    });
    try {
      const result = await this.inner.complete(request);
      await db.aIJob.update({
        where: { id: row.id },
        data: {
          status: 'SUCCEEDED',
          promptDigest: result.meta.promptDigest,
          inputTokens: result.meta.inputTokens,
          outputTokens: result.meta.outputTokens,
          latencyMs: result.meta.latencyMs,
          attempts: result.meta.attempts,
          finishedAt: new Date(),
        },
      });
      return result;
    } catch (error) {
      await db.aIJob.update({
        where: { id: row.id },
        data: {
          status: 'FAILED',
          failureReason: error instanceof LlmError ? error.userMessage : 'That did not finish.',
          finishedAt: new Date(),
        },
      });
      throw error;
    }
  }
}
