import {
  blocking,
  checkDraft,
  type DraftContext,
  type DraftIssue,
  type EmailDraftOutput,
} from '@coldprep/shared';
import { EMAIL_DRAFT_V2 } from './prompt-registry';
import type { GroundingFact, LlmPort } from './llm.port';

/**
 * Asking a model for a cold email, and not believing it (FR-024, SRS 11, NFR-016).
 *
 * The model is shown a closed list of facts and nothing else about the student. What
 * comes back is read by `checkDraft`; a draft with any claim outside the facts is
 * refused. It gets one chance to correct itself, told only what kind of thing was
 * wrong, and after that there is no model draft: the caller falls back to the plain
 * draft written from the facts. Nothing here ever returns text that failed the checks.
 *
 * The company and role lines come from pages and postings, so they travel as
 * untrusted data and not as approved facts (SRS 8).
 */

export interface DraftAttempt {
  /** Null when the model's draft was refused. */
  draft: EmailDraftOutput | null;
  issues: DraftIssue[];
  attempts: number;
  /** What kinds of problem the refused drafts had, for the audit trail. */
  refusedCodes: string[];
}

const APPROVED_GROUPS = new Set(['STUDENT', 'EXPERIENCE', 'CONTACT']);

export function factsForModel(ctx: DraftContext): {
  approved: GroundingFact[];
  untrusted: string;
} {
  const approved: GroundingFact[] = [];
  const lines: string[] = [];
  for (const f of ctx.facts) {
    if (APPROVED_GROUPS.has(f.group) || f.key === 'company.name') {
      approved.push({ key: f.key, value: f.text, origin: 'STUDENT_PROFILE' });
    } else {
      lines.push(`[${f.key}] ${f.text}`);
    }
  }
  return { approved, untrusted: lines.join('\n') };
}

const explain = (issues: readonly DraftIssue[]): string =>
  [...new Set(issues.map((i) => i.code))]
    .map(
      (code) =>
        ({
          NUMBER: 'a number or amount that is not in the facts',
          NAME: 'a name or technology that is not in the facts',
          RELATIONSHIP: 'a claim of knowing or having spoken to the recipient',
          HIRING: 'a claim about hiring or a posting that no fact supports',
          LINK: 'a link that is not one of the student’s own',
          PLACEHOLDER: 'a placeholder left in the text',
          UNKNOWN_FACT: 'a fact key that was not given',
          EMPTY: 'an empty subject or body',
          LENGTH: 'length',
        })[code] ?? code,
    )
    .join('; ');

export async function draftWithModel(llm: LlmPort, ctx: DraftContext): Promise<DraftAttempt> {
  const { approved, untrusted } = factsForModel(ctx);
  let issues: DraftIssue[] = [];
  const refusedCodes: string[] = [];

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const { output } = await llm.complete({
      kind: 'EMAIL_DRAFT',
      promptId: EMAIL_DRAFT_V2.id,
      promptVersion: EMAIL_DRAFT_V2.version,
      variables:
        attempt === 1
          ? {}
          : {
              correction: `Your last draft had ${explain(issues)}. Remove it and use only the facts.`,
            },
      grounding: approved,
      untrustedContext: untrusted
        ? [{ label: 'what was read about the company and the role', text: untrusted }]
        : [],
      outputSchema: EMAIL_DRAFT_V2.outputSchema,
    });

    issues = checkDraft(output, ctx, output.usedFacts);
    if (blocking(issues).length === 0) {
      return { draft: output, issues, attempts: attempt, refusedCodes };
    }
    refusedCodes.push(...blocking(issues).map((i) => i.code));
  }
  return { draft: null, issues, attempts: 2, refusedCodes };
}
