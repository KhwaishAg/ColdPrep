import { AnthropicTransport, OpenAiCompatibleTransport } from './llm-transport';
import { PromptedLlm } from './prompted-llm';
import type { LlmPort } from './llm.port';

export interface LlmConfig {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
}

/**
 * Builds the configured LLM (SRS §3.2: provider-agnostic).
 *
 * Returns `null` when no key or model is set, and callers treat that as "AI is
 * not configured" and say so — rather than the whole feature failing opaquely,
 * or worse, falling back to something that looks like AI output but is not.
 */
export function createLlm(config: LlmConfig): LlmPort | null {
  if (!config.apiKey || !config.model) return null;

  const transport =
    config.provider === 'anthropic'
      ? new AnthropicTransport(config.apiKey, config.baseUrl || undefined)
      : new OpenAiCompatibleTransport(config.apiKey, config.baseUrl || undefined);

  return new PromptedLlm(transport, config.model);
}
