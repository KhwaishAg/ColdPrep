import { LlmError } from './errors';

/**
 * The thin, provider-specific half of the LLM boundary (SRS §6.4).
 *
 * A transport does one thing: send a system prompt and a user message to a
 * provider and return the text. Prompt rendering, JSON parsing, schema
 * validation, retries and audit metadata are provider-independent and live in
 * `PromptedLlm`, so adding a provider is one small class and cannot change the
 * guardrails.
 */
export interface LlmTransport {
  readonly provider: string;
  send(input: {
    model: string;
    system: string;
    user: string;
    maxOutputTokens: number;
    timeoutMs: number;
  }): Promise<{ text: string; inputTokens: number | null; outputTokens: number | null }>;
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  provider: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      // SRS §6.4: every call has a timeout. A hung provider must not pin a worker.
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new LlmError(provider, 'The AI service did not answer in time. Try again.');
  }

  if (!response.ok) {
    // 429 (rate limit) and 5xx (overload) are worth retrying; any other 4xx is
    // our request being wrong. They get different wording because the right
    // response differs: a free tier that has hit its limit needs a longer wait.
    const retryable = response.status === 429 || response.status >= 500;
    // The provider's body is deliberately not forwarded: it can echo the prompt.
    const message =
      response.status === 429
        ? 'The AI service has hit its usage limit for now. Try again in a few minutes.'
        : retryable
          ? 'The AI service is overloaded right now. Try again shortly.'
          : 'The AI service rejected that request.';
    throw new LlmError(provider, message, retryable);
  }

  return response.json();
}

/** Anthropic Messages API. */
export class AnthropicTransport implements LlmTransport {
  readonly provider = 'anthropic';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://api.anthropic.com',
  ) {}

  async send(input: Parameters<LlmTransport['send']>[0]) {
    const data = (await postJson(
      `${this.baseUrl}/v1/messages`,
      { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      {
        model: input.model,
        max_tokens: input.maxOutputTokens,
        system: input.system,
        messages: [{ role: 'user', content: input.user }],
      },
      input.timeoutMs,
      this.provider,
    )) as {
      content?: { type: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text = (data.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');

    return {
      text,
      inputTokens: data.usage?.input_tokens ?? null,
      outputTokens: data.usage?.output_tokens ?? null,
    };
  }
}

/** Any OpenAI-compatible chat completions endpoint (OpenAI, Ollama, vLLM, gateways). */
export class OpenAiCompatibleTransport implements LlmTransport {
  readonly provider = 'openai-compatible';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://api.openai.com/v1',
  ) {}

  async send(input: Parameters<LlmTransport['send']>[0]) {
    const data = (await postJson(
      `${this.baseUrl.replace(/\/$/, '')}/chat/completions`,
      { Authorization: `Bearer ${this.apiKey}` },
      {
        model: input.model,
        max_tokens: input.maxOutputTokens,
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: input.user },
        ],
      },
      input.timeoutMs,
      this.provider,
    )) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    return {
      text: data.choices?.[0]?.message?.content ?? '',
      inputTokens: data.usage?.prompt_tokens ?? null,
      outputTokens: data.usage?.completion_tokens ?? null,
    };
  }
}
