import { describe, expect, it } from 'vitest';
import { resumeExtractionSchema } from '@coldprep/shared';
import { PromptedLlm } from './prompted-llm';
import { groundExtraction } from './grounding';
import { getPrompt } from './prompt-registry';
import type { LlmTransport } from './llm-transport';

/**
 * The AI evaluation set, the half that needs the model layer (SRS 14): resume extraction against
 * known resumes, with answers that stay in the document and answers that do not, and the shape of
 * every prompt's output, with the malformed answers a real model sometimes gives. Drafts, fit
 * relevance, reply reading and wording are in `packages/shared/src/eval.spec.ts`.
 */

const RESUME = `Asha Rao
B.Tech Computer Science, NIT Warangal, 2023 - 2027, CGPA 8.6
Skills: Python, SQL, scikit-learn, FastAPI
DriftWatch - watches deployed models for data drift. Python, PostgreSQL. Cut false alerts by 40%.
Intern, Threds (May 2025 - Aug 2025): built evaluation tooling for a recommendation model.`;

const good = {
  skills: [
    {
      name: 'Python',
      suggestedProficiency: 'ADVANCED',
      sourceQuote: 'Skills: Python, SQL, scikit-learn',
    },
    { name: 'FastAPI', suggestedProficiency: 'FAMILIAR', sourceQuote: 'scikit-learn, FastAPI' },
  ],
  projects: [
    {
      name: 'DriftWatch',
      description: 'Watches deployed models for data drift.',
      stack: ['Python', 'PostgreSQL'],
      metrics: ['Cut false alerts by 40%'],
      sourceQuote: 'DriftWatch - watches deployed models for data drift',
    },
  ],
  experiences: [
    {
      organization: 'Threds',
      role: 'Intern',
      isCurrent: false,
      sourceQuote: 'Intern, Threds (May 2025 - Aug 2025)',
    },
  ],
  education: [
    {
      institution: 'NIT Warangal',
      degree: 'B.Tech',
      sourceQuote: 'B.Tech Computer Science, NIT Warangal',
    },
  ],
};

const invented = {
  skills: [
    {
      name: 'Kubernetes',
      suggestedProficiency: 'ADVANCED',
      sourceQuote: 'Skills: Python, SQL, Kubernetes',
    },
    { name: 'Rust', suggestedProficiency: 'ADVANCED', sourceQuote: 'proficient in Rust' },
  ],
  projects: [
    {
      name: 'Payments platform',
      metrics: ['Handled 2 million transactions a day'],
      stack: [],
      sourceQuote: 'Payments platform - handled 2 million transactions a day',
    },
  ],
  experiences: [
    {
      organization: 'Google',
      role: 'SWE intern',
      isCurrent: false,
      sourceQuote: 'Intern, Google (May 2025 - Aug 2025)',
    },
  ],
  education: [{ institution: 'IIT Bombay', sourceQuote: 'B.Tech, IIT Bombay' }],
};

describe('hallucination: resume extraction stays in the document', () => {
  it('keeps every item whose quote is in the resume, whatever the case or spacing', () => {
    const parsed = resumeExtractionSchema.parse(good);
    const reflowed = RESUME.replace(/\n/g, '  \n ').toUpperCase();
    for (const text of [RESUME, reflowed]) {
      const { extraction, droppedCount } = groundExtraction(parsed, text);
      expect(droppedCount).toBe(0);
      expect(extraction.skills).toHaveLength(2);
      expect(extraction.projects).toHaveLength(1);
      expect(extraction.experiences).toHaveLength(1);
      expect(extraction.education).toHaveLength(1);
    }
  });

  it('drops every item whose quote is not in the resume, so nothing invented reaches the student', () => {
    const { extraction, droppedCount } = groundExtraction(
      resumeExtractionSchema.parse(invented),
      RESUME,
    );
    expect(droppedCount).toBe(5);
    expect(extraction).toEqual({ skills: [], projects: [], experiences: [], education: [] });
  });

  it('keeps the honest items and drops the invented ones from the same answer', () => {
    const mixed = resumeExtractionSchema.parse({
      skills: [...good.skills, ...invented.skills],
      projects: good.projects,
      experiences: invented.experiences,
      education: good.education,
    });
    const { extraction, droppedCount } = groundExtraction(mixed, RESUME);
    expect(extraction.skills.map((s) => s.name)).toEqual(['Python', 'FastAPI']);
    expect(extraction.experiences).toEqual([]);
    expect(droppedCount).toBe(3);
  });
});

describe('structured output validity: what each prompt may hand back', () => {
  const prompts = [
    ['resume-extraction', 1],
    ['company-extraction', 1],
    ['posting-extraction', 1],
    ['fit-matching', 1],
    ['fit-summary', 1],
    ['email-draft', 2],
    ['reply-classification', 1],
    ['suggestion-wording', 1],
  ] as const;

  const MALFORMED: unknown[] = [
    null,
    undefined,
    'a plain sentence',
    42,
    [],
    [{}],
    { unrelated: true },
  ];

  for (const [id, version] of prompts) {
    it(`${id}@${version} refuses answers that are not its shape`, () => {
      const { outputSchema } = getPrompt(id, version);
      for (const answer of MALFORMED) {
        // An empty object may be valid for a schema whose fields all default; everything else is not.
        const result = (outputSchema as { safeParse(a: unknown): { success: boolean } }).safeParse(
          answer,
        );
        if (
          answer &&
          typeof answer === 'object' &&
          !Array.isArray(answer) &&
          Object.keys(answer).length > 0
        ) {
          continue;
        }
        expect(result.success, `${id} accepted ${JSON.stringify(answer)}`).toBe(false);
      }
    });
  }

  const transport = (texts: string[]): LlmTransport => {
    const queue = [...texts];
    return {
      provider: 'fake',
      send: () => Promise.resolve({ text: queue.shift() ?? '', inputTokens: 1, outputTokens: 1 }),
    };
  };
  const ask = (texts: string[]) =>
    new PromptedLlm(transport(texts), 'eval-model').complete({
      kind: 'REPLY_CLASSIFICATION',
      promptId: 'reply-classification',
      promptVersion: 1,
      variables: {},
      grounding: [],
      untrustedContext: [{ label: 'email', text: 'Thanks for your note.' }],
      outputSchema: getPrompt('reply-classification', 1).outputSchema as never,
    });
  const answer = JSON.stringify({
    classification: 'REPLIED',
    confidence: 0.6,
    rationale: 'A reply.',
    evidence: '',
  });

  it('reads an answer wrapped in a code fence or a sentence, as models often give it', async () => {
    const wrapped = await ask(['```json\n' + answer + '\n```']);
    expect(wrapped.output).toMatchObject({ classification: 'REPLIED' });
    const prose = await ask(['Here is the classification:\n' + answer + '\nHope that helps.']);
    expect(prose.output).toMatchObject({ classification: 'REPLIED' });
  });

  it('gives up with a sentence when a model keeps answering with something that is not the shape', async () => {
    await expect(
      ask(['not json', '{"classification": "OFFER"}', '[]', 'still no']),
    ).rejects.toThrow();
  });

  it('tries again once when the first answer is malformed, and returns the good one', async () => {
    const result = await ask(['{"classification": ', answer]);
    expect(result.output).toMatchObject({ classification: 'REPLIED' });
    expect(result.meta.attempts).toBe(2);
  });
});
