/**
 * A failure talking to an LLM provider.
 *
 * Lives here rather than in the API because the AI layer runs in the worker too,
 * which has no HTTP error filter. `userMessage` is already written for a person
 * (UI 40) and is what lands on the job record; provider bodies are never
 * forwarded because they can echo the prompt (NFR-013).
 */
export class LlmError extends Error {
  constructor(
    readonly provider: string,
    readonly userMessage: string,
    readonly retryable = true,
  ) {
    super(userMessage);
    this.name = 'LlmError';
  }
}
