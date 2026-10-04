import type { PrismaClient } from '@coldprep/db';
import { latestFit, loadFitInputs, saveFitAssessment } from '@coldprep/db';
import {
  FIT_MATCHING_V1,
  FIT_SUMMARY_V1,
  groundFitMatches,
  groundFitSummary,
  type GroundingFact,
  type LlmPort,
} from '@coldprep/ai';
import {
  FIT_ENGINE_VERSION,
  assessFit,
  describeFit,
  type AiFitMatch,
  type FitBand,
  type FitResult,
} from '@coldprep/shared';
import { callAudited } from './audited-llm';

/** A sentence for the student. Carried to the job record unchanged, and not worth retrying. */
export class FitError extends Error {
  readonly retryable = false;
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = 'FitError';
  }
}

export interface FitRunnerDeps {
  db: PrismaClient;
  /** Null when no model is configured. The fit is still worked out, without the sentence. */
  llm: LlmPort | null;
  modelName?: string;
  now?: () => Date;
}

export interface FitContext {
  userId: string;
  queueJobId?: string | null;
  progress?(percent: number, message: string): Promise<void>;
}

export interface FitOutcome {
  assessmentId: string;
  /** True when nothing relevant had changed, so the earlier assessment stands. */
  reused: boolean;
  score: number | null;
  band: FitBand | null;
  summaryIsAi: boolean;
  message: string;
}

/**
 * Works out how well a student's profile covers a role (FR-023, SRS 3.5, SRS 11).
 *
 * The score comes from the rules in `@coldprep/shared`. A model is optional and can
 * do two things only: point at profile items that cover requirements the rules
 * could not place (each checked against the item's own text), and restate the
 * finished result in a sentence (checked for invented figures). If either fails,
 * the result is the rules' result with a plain sentence.
 *
 * A new row is stored per run, so how a fit changed over time is kept (SRS 3.5).
 * When nothing the score depends on has changed, the earlier row stands and no
 * model is called (NFR-004).
 */
export class FitRunner {
  constructor(private readonly deps: FitRunnerDeps) {}

  async run(
    input: { opportunityId: string; useAi: boolean },
    ctx: FitContext,
  ): Promise<FitOutcome> {
    const { db } = this.deps;
    const say = (p: number, m: string) => ctx.progress?.(p, m) ?? Promise.resolve();

    const loaded = await loadFitInputs(db, ctx.userId, input.opportunityId);
    if (!loaded) throw new FitError('That role is not here any more.');
    if (!loaded.profileReady) {
      throw new FitError(
        'There is nothing in your profile to compare yet. Add skills, projects or experience, then check again.',
      );
    }

    const profile = await db.studentProfile.findUnique({
      where: { userId: ctx.userId },
      select: { aiEnabled: true },
    });
    const aiOn =
      input.useAi && Boolean(this.deps.llm?.isConfigured()) && profile?.aiEnabled !== false;

    const latest = await latestFit(db, ctx.userId, input.opportunityId);
    if (latest && latest.inputsDigest === loaded.digest && (!aiOn || latest.summaryIsAi)) {
      return {
        assessmentId: latest.id,
        reused: true,
        score: latest.score,
        band: latest.band as FitBand | null,
        summaryIsAi: latest.summaryIsAi,
        message:
          'Nothing in your profile or this role has changed, so the earlier check still stands.',
      };
    }

    await say(20, 'Comparing against your profile...');
    const now = (this.deps.now ?? (() => new Date()))();
    const base = {
      profile: loaded.profile,
      requirements: loaded.requirements,
      opportunity: loaded.opportunity,
      now,
    };
    let result: FitResult = assessFit(base);
    let promptVersion: string | null = null;
    let aiHelped = false;

    if (aiOn && this.deps.llm) {
      const llm = this.deps.llm;
      const modelName = this.deps.modelName ?? 'unknown';
      const subject = { type: 'Opportunity', id: loaded.opportunity.id };

      // 1. Requirements the rules could not place: ask which profile item, if any, covers them.
      if (result.unplaced.length > 0) {
        await say(45, 'Looking for evidence in your projects and experience...');
        try {
          const facts: GroundingFact[] = loaded.items.map((i) => ({
            key: i.key,
            value: i.text,
            origin: 'STUDENT_PROFILE',
          }));
          const { output } = await callAudited({
            db,
            llm,
            modelName,
            userId: ctx.userId,
            queueJobId: ctx.queueJobId,
            kind: 'FIT_ASSESSMENT',
            prompt: FIT_MATCHING_V1,
            subject,
            grounding: facts,
            untrusted: [
              {
                label: 'requirements the role asks for',
                text: result.unplaced
                  .map((r) => `[${r.id}] ${r.label} — "${r.rawText}"`)
                  .join('\n'),
              },
            ],
          });
          const grounded = groundFitMatches(
            output,
            new Set(result.unplaced.map((r) => r.id)),
            loaded.items,
          );
          if (grounded.matches.length > 0) {
            result = assessFit({ ...base, aiMatches: grounded.matches as AiFitMatch[] });
            aiHelped = true;
          }
        } catch {
          // Without the model's help the rules' answer stands.
        }
      }

      // 2. One or two sentences restating the finished result.
      await say(75, 'Writing it up...');
      let summary = describeFit(result);
      let summaryIsAi = false;
      if (result.score !== null && result.band !== null) {
        try {
          const covered = result.evidence.length;
          const { output, promptVersion: used } = await callAudited({
            db,
            llm,
            modelName,
            userId: ctx.userId,
            queueJobId: ctx.queueJobId,
            kind: 'FIT_ASSESSMENT',
            prompt: FIT_SUMMARY_V1,
            subject,
            grounding: [
              { key: 'score', value: `${result.score} out of 100`, origin: 'STUDENT_PROFILE' },
              { key: 'band', value: result.band, origin: 'STUDENT_PROFILE' },
              {
                key: 'requirements checked',
                value: String(result.scoredCount),
                origin: 'STUDENT_PROFILE',
              },
              {
                key: 'with something in the profile',
                value: String(covered),
                origin: 'STUDENT_PROFILE',
              },
              { key: 'gaps', value: String(result.gaps.length), origin: 'STUDENT_PROFILE' },
            ],
            // Names of requirements come from a posting, so they are data, not approved facts.
            untrusted: [
              {
                label: 'what covers the requirements, and the gaps',
                text: [
                  ...result.evidence.map(
                    (e) => `COVERED (${e.strength}): ${e.requirement} — ${e.how}`,
                  ),
                  ...result.gaps.map((g) => `GAP (${g.severity}): ${g.requirement} — ${g.reason}`),
                ].join('\n'),
              },
            ],
          });
          const checked = groundFitSummary(output, [
            result.score,
            result.scoredCount,
            covered,
            result.gaps.length,
            100,
          ]);
          if (checked) {
            summary = checked;
            summaryIsAi = true;
            promptVersion = used;
          }
        } catch {
          // The plain sentence is used.
        }
      }

      await say(92, 'Saving...');
      const row = await saveFitAssessment(db, {
        userId: ctx.userId,
        opportunityId: input.opportunityId,
        result,
        summary,
        summaryIsAi,
        digest: loaded.digest,
        modelVersion:
          summaryIsAi || aiHelped ? `${FIT_ENGINE_VERSION}+${modelName}` : FIT_ENGINE_VERSION,
        promptVersion,
      });
      return this.outcome(row.id, result, summaryIsAi);
    }

    await say(92, 'Saving...');
    const row = await saveFitAssessment(db, {
      userId: ctx.userId,
      opportunityId: input.opportunityId,
      result,
      summary: describeFit(result),
      summaryIsAi: false,
      digest: loaded.digest,
      modelVersion: FIT_ENGINE_VERSION,
      promptVersion: null,
    });
    return this.outcome(row.id, result, false);
  }

  private outcome(id: string, result: FitResult, summaryIsAi: boolean): FitOutcome {
    return {
      assessmentId: id,
      reused: false,
      score: result.score,
      band: result.band,
      summaryIsAi,
      message:
        result.score === null
          ? 'That role lists too few requirements to judge a fit.'
          : `Checked how you fit: ${result.score}% match.`,
    };
  }
}
