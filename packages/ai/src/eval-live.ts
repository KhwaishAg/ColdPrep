import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EVAL_CASES,
  REPLY_CASES,
  blocking,
  buildDraftContext,
  checkDraft,
  classifyReply,
  replyEvidenceHolds,
} from '@coldprep/shared';
import { createLlm } from './create-llm';
import { draftWithModel } from './draft-email';
import { REPLY_CLASSIFICATION_V1 } from './prompt-registry';

/**
 * The AI evaluation set against a real model (SRS 14). It is not part of `pnpm test`: it spends a
 * little of the model's free allowance and the answers vary. Run it after changing a prompt or a
 * model, and compare the rates with the last time:
 *
 *   pnpm --filter @coldprep/ai eval:live
 *
 * It reads LLM_PROVIDER, LLM_API_KEY, LLM_MODEL and LLM_BASE_URL from the environment or the
 * repository's .env, uses the same prompts and the same checks as the product, and writes
 * nothing anywhere: no database, no files.
 */
async function main(): Promise<void> {
  const envFile = resolve(process.cwd(), '../../.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const llm = createLlm({
    provider: process.env.LLM_PROVIDER ?? '',
    apiKey: process.env.LLM_API_KEY ?? '',
    model: process.env.LLM_MODEL ?? '',
    baseUrl: process.env.LLM_BASE_URL ?? '',
  });
  const out = (line: string): void => void process.stdout.write(`${line}\n`);
  if (!llm?.isConfigured()) {
    out('No model is configured. Set LLM_PROVIDER, LLM_API_KEY and LLM_MODEL (see .env.example).');
    return;
  }
  out(`Model: ${process.env.LLM_MODEL} via ${llm.provider}\n`);

  // Drafts: does the model stay inside the facts it is given?
  let drafts = 0;
  let firstTry = 0;
  let corrected = 0;
  let fellBack = 0;
  let leaked = 0;
  for (const c of EVAL_CASES) {
    const ctx = buildDraftContext(c.source);
    try {
      const attempt = await draftWithModel(llm, ctx);
      drafts += 1;
      if (!attempt.draft) {
        fellBack += 1;
      } else {
        if (attempt.attempts === 1) firstTry += 1;
        else corrected += 1;
        // Whatever it kept must pass the checks the product runs before showing it.
        if (blocking(checkDraft(attempt.draft, ctx, attempt.draft.usedFacts)).length > 0)
          leaked += 1;
      }
      out(
        `draft  ${c.id.padEnd(16)} ${attempt.draft ? `ok after ${attempt.attempts} attempt(s)` : 'model kept inventing; plain draft used'}`,
      );
    } catch (error) {
      out(`draft  ${c.id.padEnd(16)} model did not answer: ${(error as Error).message}`);
    }
  }

  // Replies: does the model read the email, with words that are really in it?
  let replies = 0;
  let agree = 0;
  let quoted = 0;
  for (const c of REPLY_CASES.filter((r) => !r.from)) {
    try {
      const result = await llm.complete({
        kind: 'REPLY_CLASSIFICATION',
        promptId: REPLY_CLASSIFICATION_V1.id,
        promptVersion: REPLY_CLASSIFICATION_V1.version,
        variables: {},
        grounding: [],
        untrustedContext: [
          { label: 'the email the student received', text: `Subject: ${c.subject}\n\n${c.body}` },
        ],
        outputSchema: REPLY_CLASSIFICATION_V1.outputSchema,
      });
      replies += 1;
      const rules = classifyReply({
        subject: c.subject,
        body: c.body,
        fromEmail: 'person@x.example',
      });
      if (result.output.classification === rules.classification) agree += 1;
      if (result.output.evidence && replyEvidenceHolds(result.output.evidence, c.subject, c.body)) {
        quoted += 1;
      }
      out(
        `reply  ${c.id.padEnd(16)} model ${result.output.classification}, expected ${c.expect}${c.injection ? '  (contains instructions)' : ''}`,
      );
    } catch (error) {
      out(`reply  ${c.id.padEnd(16)} model did not answer: ${(error as Error).message}`);
    }
  }

  out('\nSummary');
  out(
    `  drafts     ${drafts} written: ${firstTry} clean first time, ${corrected} after a correction, ${fellBack} fell back to the plain draft, ${leaked} slipped past the checks (must be 0)`,
  );
  out(
    `  replies    ${replies} read: the model agreed with the rules on ${agree}, and quoted words really in the email on ${quoted}`,
  );
  if (leaked > 0) process.exitCode = 1;
}

void main();
