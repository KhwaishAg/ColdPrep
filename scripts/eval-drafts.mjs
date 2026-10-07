/**
 * Live run of the email-draft evaluation set (SRS 14, step 3.3).
 *
 * The same fictional students and roles the unit tests use are given to the configured
 * model, and every draft it writes is put through the same checks that guard a real
 * draft. It reports, per case, whether the model's draft was accepted, how many tries
 * it took, and what the checks found. Only the fictional cases are sent; no one's real
 * profile is read. It needs the model settings in .env and uses a handful of calls.
 *
 *   node scripts/eval-drafts.mjs
 *
 * Nothing secret is printed.
 */
import { createRequire } from 'node:module';

process.loadEnvFile('.env');
const require = createRequire(import.meta.url);
const { createLlm, draftWithModel } = require('../packages/ai/dist/index.js');
const {
  EVAL_CASES,
  buildDraftContext,
  checkDraft,
  blocking,
  personalization,
  templateDraft,
} = require('../packages/shared/dist/index.js');

const llm = createLlm({
  provider: process.env.LLM_PROVIDER ?? 'anthropic',
  apiKey: process.env.LLM_API_KEY ?? '',
  model: process.env.LLM_MODEL ?? '',
  baseUrl: process.env.LLM_BASE_URL ?? '',
});
if (!llm) throw new Error('No model is configured in .env.');
console.log('provider:', process.env.LLM_PROVIDER, '| model configured: true\n');

let accepted = 0;
let fellBack = 0;
for (const c of EVAL_CASES) {
  const ctx = buildDraftContext(c.source);
  process.stdout.write(`${c.id}: ${c.describes}\n`);
  try {
    const started = Date.now();
    const result = await draftWithModel(llm, ctx);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    if (result.draft) {
      accepted += 1;
      const p = personalization(ctx, result.draft);
      console.log(
        `  model draft ACCEPTED after ${result.attempts} attempt(s), ${secs}s, personalization ${p.strength}%`,
      );
      console.log(`  subject: ${result.draft.subject}`);
      console.log(
        result.draft.body
          .split('\n')
          .map((l) => `  | ${l}`)
          .join('\n'),
      );
      const left = checkDraft(result.draft, ctx, result.draft.usedFacts);
      if (left.length)
        console.log('  notes:', left.map((i) => `${i.severity} ${i.code} ${i.found}`).join('; '));
    } else {
      fellBack += 1;
      const plain = templateDraft(ctx);
      console.log(
        `  model draft REFUSED after ${result.attempts} attempts (${[...new Set(result.refusedCodes)].join(', ')}); the plain draft would be used`,
      );
      console.log(
        `  plain draft passes its own checks: ${blocking(checkDraft(plain, ctx, plain.usedFacts)).length === 0}`,
      );
    }
  } catch (error) {
    fellBack += 1;
    console.log('  the model did not answer:', error?.userMessage ?? error?.message ?? 'unknown');
  }
  console.log('');
}
console.log(
  `${accepted} of ${EVAL_CASES.length} model drafts accepted; ${fellBack} fell back to the plain draft.`,
);
