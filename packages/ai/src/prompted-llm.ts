import { createHash } from 'node:crypto';
import { LlmError } from './errors';
import { getPrompt } from './prompt-registry';
import type { LlmTransport } from './llm-transport';
import type { LlmPort, LlmRequest, LlmResponse } from './llm.port';

/**
 * The provider-independent half of the LLM boundary (SRS §6.4, §11).
 *
 * Everything the spec asks of "all LLM calls" happens here, once, whichever
 * provider sits underneath: the prompt comes from the versioned registry, the
 * call has a timeout, the output must parse as JSON *and* satisfy the caller's
 * schema, a bad answer is retried a bounded number of times, and the audit
 * metadata is assembled for the `AIJob` row.
 */
export class PromptedLlm implements LlmPort {
  /** One retry on invalid output. More would mostly pay to repeat the same mistake. */
  private static readonly MAX_ATTEMPTS = 2;

  constructor(
    private readonly transport: LlmTransport,
    private readonly defaultModel: string,
  ) {}

  get provider(): string {
    return this.transport.provider;
  }

  isConfigured(): boolean {
    return Boolean(this.defaultModel);
  }

  async complete<TOutput>(request: LlmRequest<TOutput>): Promise<LlmResponse<TOutput>> {
    const prompt = getPrompt(request.promptId, request.promptVersion);
    const model = request.model ?? this.defaultModel;
    const user = renderUserMessage(prompt.task, request);
    const digest = createHash('sha256').update(prompt.system).update(user).digest('hex');

    const started = Date.now();
    let inputTokens = 0;
    let outputTokens = 0;
    let feedback = '';

    for (let attempt = 1; attempt <= PromptedLlm.MAX_ATTEMPTS; attempt += 1) {
      const result = await this.transport.send({
        model,
        system: prompt.system,
        user: feedback ? `${user}\n\n${feedback}` : user,
        maxOutputTokens: request.maxOutputTokens ?? prompt.maxOutputTokens,
        timeoutMs: request.timeoutMs ?? prompt.timeoutMs,
      });

      inputTokens += result.inputTokens ?? 0;
      outputTokens += result.outputTokens ?? 0;

      const parsed = parseJson(result.text);
      const validated = parsed.ok
        ? request.outputSchema.safeParse(parsed.value)
        : ({ success: false, error: parsed.reason } as const);

      if (validated.success) {
        return {
          output: validated.data,
          meta: {
            provider: this.transport.provider,
            model,
            promptId: request.promptId,
            promptVersion: request.promptVersion,
            promptDigest: digest,
            inputTokens: inputTokens || null,
            outputTokens: outputTokens || null,
            latencyMs: Date.now() - started,
            attempts: attempt,
          },
        };
      }

      // Tell the model what was wrong, without echoing its own output back in
      // full: that output may itself contain the hostile text we are guarding
      // against.
      feedback =
        'Your previous answer was not valid. Reply again with ONLY the JSON object ' +
        'described, matching the shape exactly.';
    }

    // SRS §11: a schema failure is a failure. Partial text is not a result.
    throw new LlmError(
      this.transport.provider,
      'The AI service returned something unusable. Try again.',
      false,
    );
  }
}

/** Models sometimes wrap JSON in prose or a fence despite being told not to. */
export function parseJson(
  text: string,
): { ok: true; value: unknown } | { ok: false; reason: string } {
  const trimmed = text.trim();
  const candidates = [trimmed];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));

  for (const candidate of candidates) {
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      // try the next candidate
    }
  }
  return { ok: false, reason: 'not JSON' };
}

/**
 * Builds the user message with trusted and untrusted content kept apart.
 *
 * Untrusted text goes inside fenced tags, and any attempt inside it to close the
 * fence early is neutralised, so a document cannot break out and present
 * itself as instructions (SRS §8, §11).
 */
export function renderUserMessage<T>(task: string, request: LlmRequest<T>): string {
  const parts: string[] = [task];

  const variables = Object.entries(request.variables);
  if (variables.length > 0) {
    parts.push(variables.map(([key, value]) => `${key}: ${String(value)}`).join('\n'));
  }

  if (request.grounding.length > 0) {
    parts.push(
      '<approved_facts>\n' +
        request.grounding.map((fact) => `- [${fact.key}] ${fact.value}`).join('\n') +
        '\n</approved_facts>',
    );
  }

  for (const document of request.untrustedContext ?? []) {
    const safe = document.text.replace(/<\/?untrusted_document[^>]*>/gi, '[tag removed]');
    parts.push(`<untrusted_document label="${document.label}">\n${safe}\n</untrusted_document>`);
  }

  return parts.join('\n\n');
}
