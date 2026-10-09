import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES } from '@coldprep/shared';
import { Prisma } from '@coldprep/db';
import {
  LlmError,
  RESUME_EXTRACTION_V1,
  createLlm,
  groundExtraction,
  type LlmPort,
} from '@coldprep/ai';
import { DraftRunner, FitRunner, SuggestionWordingRunner } from '@coldprep/ingestion';
import type { DraftRequest, WordingItem } from '@coldprep/shared';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';
import { workerEnv } from '../config';

type AiJobData =
  | { kind: 'RESUME_EXTRACTION'; resumeId: string }
  | { kind: 'FIT_ASSESSMENT'; opportunityId: string; useAi: boolean }
  | { kind: 'EMAIL_DRAFT'; request: DraftRequest }
  | { kind: 'SUGGESTION_WORDING'; items: WordingItem[] };

/**
 * Every LLM call runs here (SRS §6.4, §11).
 *
 * The job writes an `AIJob` row — provider, model, prompt id and version,
 * digest, token counts, latency, outcome — so any stored AI output can be
 * traced to the exact prompt that produced it. The prompt itself is not stored,
 * only its digest (NFR-009).
 */
@Processor(QUEUE_NAMES.ai, { concurrency: QUEUE_POLICIES[QUEUE_NAMES.ai].concurrency })
export class AiProcessor extends BaseProcessor<AiJobData> {
  private readonly llm: LlmPort | null;

  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.ai);
    const env = workerEnv();
    this.llm = createLlm({
      provider: env.LLM_PROVIDER,
      apiKey: env.LLM_API_KEY,
      model: env.LLM_MODEL,
      baseUrl: env.LLM_BASE_URL,
    });
  }

  protected startMessage(job: EnvelopedJob<AiJobData>): string {
    if (job.data.kind === 'EMAIL_DRAFT') return 'Gathering what you have to say...';
    if (job.data.kind === 'SUGGESTION_WORDING') return 'Wording your suggestions...';
    return job.data.kind === 'FIT_ASSESSMENT'
      ? 'Comparing against your profile...'
      : 'Reading your resume...';
  }

  protected async handle(job: EnvelopedJob<AiJobData>): Promise<JobOutcome> {
    if (job.data.kind === 'SUGGESTION_WORDING') {
      // No model, no wording: the rules' own sentences stand, and nothing is an error.
      const runner = new SuggestionWordingRunner({
        db: this.jobRecords.client,
        llm: this.llm,
        modelName: workerEnv().LLM_MODEL,
      });
      const done = await runner.run({
        userId: job.data.userId,
        items: job.data.items,
        queueJobId: job.id ?? null,
      });
      return { message: `${done.kept} reworded, ${done.dropped} left as written by the rules.` };
    }
    if (job.data.kind === 'EMAIL_DRAFT') {
      return this.handleDraft(
        job as EnvelopedJob<AiJobData> & { data: { kind: 'EMAIL_DRAFT'; request: DraftRequest } },
      );
    }
    if (job.data.kind === 'FIT_ASSESSMENT')
      return this.handleFit(
        job as EnvelopedJob<AiJobData> & {
          data: { kind: 'FIT_ASSESSMENT'; opportunityId: string; useAi: boolean };
        },
      );
    const { userId, resumeId } = job.data;
    const prisma = this.jobRecords.client;

    if (!this.llm) {
      throw new UserFacingError('The AI service is not set up yet. Add a model key to enable it.');
    }

    // Scoped by owner: the payload's user id is the only authority (NFR-007).
    const resume = await prisma.resume.findFirst({
      where: { id: resumeId, userId },
      select: { id: true, textContent: true },
    });
    if (!resume?.textContent) throw new UserFacingError('That resume has no readable text.');

    const profile = await prisma.studentProfile.findUnique({
      where: { userId },
      select: { aiEnabled: true },
    });
    if (profile && !profile.aiEnabled) {
      throw new UserFacingError('AI features are turned off in Settings.');
    }

    const aiJob = await prisma.aIJob.create({
      data: {
        userId,
        kind: 'RESUME_EXTRACTION',
        status: 'RUNNING',
        provider: this.llm.provider,
        model: workerEnv().LLM_MODEL,
        promptVersion: `${RESUME_EXTRACTION_V1.id}@${RESUME_EXTRACTION_V1.version}`,
        queueJobId: job.id ?? null,
        subjectType: 'Resume',
        subjectId: resume.id,
        startedAt: new Date(),
        attempts: job.attemptsMade + 1,
      },
    });

    try {
      await this.progress(job, 30, 'Pulling out your skills and projects...');

      const result = await this.llm.complete({
        kind: 'RESUME_EXTRACTION',
        promptId: RESUME_EXTRACTION_V1.id,
        promptVersion: RESUME_EXTRACTION_V1.version,
        variables: {},
        grounding: [],
        untrustedContext: [{ label: 'resume', text: resume.textContent }],
        outputSchema: RESUME_EXTRACTION_V1.outputSchema,
      });

      await this.progress(job, 80, 'Checking each item against your resume...');

      // SRS §11: anything the model cannot quote from the resume is dropped.
      const { extraction, droppedCount } = groundExtraction(result.output, resume.textContent);

      await prisma.$transaction([
        prisma.resume.update({
          where: { id: resume.id },
          data: {
            extraction: extraction as unknown as Prisma.InputJsonValue,
            extractedAt: new Date(),
            extractionJobId: aiJob.id,
          },
        }),
        prisma.aIJob.update({
          where: { id: aiJob.id },
          data: {
            status: 'SUCCEEDED',
            output: { counts: counts(extraction), droppedUngrounded: droppedCount },
            promptDigest: result.meta.promptDigest,
            inputTokens: result.meta.inputTokens,
            outputTokens: result.meta.outputTokens,
            latencyMs: result.meta.latencyMs,
            attempts: result.meta.attempts,
            finishedAt: new Date(),
          },
        }),
      ]);

      return { result: { entityType: 'Resume', entityId: resume.id } };
    } catch (error) {
      await prisma.aIJob.update({
        where: { id: aiJob.id },
        data: {
          status: 'FAILED',
          // A sentence, never a provider payload (NFR-013).
          failureReason: userMessageOf(error),
          finishedAt: new Date(),
        },
      });
      throw error instanceof LlmError ? new UserFacingError(error.userMessage) : error;
    }
  }

  /** FR-023: works out how a profile covers a role. The score is the rules'; a model only helps and words it. */
  private async handleFit(
    job: EnvelopedJob<AiJobData> & {
      data: { kind: 'FIT_ASSESSMENT'; opportunityId: string; useAi: boolean };
    },
  ): Promise<JobOutcome> {
    const { userId, opportunityId, useAi } = job.data;
    const runner = new FitRunner({
      db: this.jobRecords.client,
      llm: this.llm,
      modelName: workerEnv().LLM_MODEL,
    });
    const outcome = await runner.run(
      { opportunityId, useAi },
      {
        userId,
        queueJobId: job.id ?? null,
        progress: (percent, message) => this.progress(job, percent, message),
      },
    );
    return {
      result: { entityType: 'Opportunity', entityId: opportunityId },
      message: outcome.message,
    };
  }

  /** FR-024: a draft email for the student to read, edit and approve. Nothing is sent. */
  private async handleDraft(
    job: EnvelopedJob<AiJobData> & { data: { kind: 'EMAIL_DRAFT'; request: DraftRequest } },
  ): Promise<JobOutcome> {
    const runner = new DraftRunner({
      db: this.jobRecords.client,
      llm: this.llm,
      modelName: workerEnv().LLM_MODEL,
    });
    const outcome = await runner.run(job.data.request, {
      userId: job.data.userId,
      queueJobId: job.id ?? null,
      progress: (percent, message) => this.progress(job, percent, message),
    });
    return {
      result: { entityType: 'Outreach', entityId: outcome.outreachId },
      message: [outcome.message, ...outcome.notes].join(' '),
    };
  }
}

function counts(extraction: {
  skills: unknown[];
  projects: unknown[];
  experiences: unknown[];
  education: unknown[];
}) {
  return {
    skills: extraction.skills.length,
    projects: extraction.projects.length,
    experiences: extraction.experiences.length,
    education: extraction.education.length,
  };
}

function userMessageOf(error: unknown): string {
  if (error instanceof LlmError) return error.userMessage;
  if (error instanceof UserFacingError) return error.userMessage;
  return 'That did not finish.';
}

/** An error whose message is already written for the student (UI §40). */
class UserFacingError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = 'UserFacingError';
  }
}
