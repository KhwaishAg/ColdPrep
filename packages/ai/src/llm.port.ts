/**
 * The LLM boundary (SRS 6.4, SRS 11, NFR-014).
 *
 * Every model call in ColdPrep goes through this one interface. The provider is
 * configuration, not architecture, which is what SRS 3.2 means by
 * "provider-agnostic". Implemented in step 1.2.
 *
 * The shape encodes the guardrails rather than leaving them to each caller:
 *
 *   - a request names a **versioned prompt**, not a prompt string, so output is
 *     reproducible and attributable (SRS 11)
 *   - a request declares the **schema** its output must satisfy; an unvalidated
 *     response is a failure, not a result
 *   - untrusted text travels in `untrustedContext`, clearly separated from
 *     instructions. Company pages, job descriptions and emails are data. The
 *     implementation must never let them act as instructions (SRS 8, SRS 11)
 *   - `grounding` is the closed set of facts the model may draw on, which is how
 *     FR-024's "never invent achievements" is enforceable rather than hoped for
 */

import type { AIJobKind } from '@coldprep/shared';

/** A fact the model is allowed to use, with where it came from. */
export interface GroundingFact {
  /** Stable key the prompt refers to, e.g. "project.3.metrics". */
  readonly key: string;
  readonly value: string;
  /** Where it came from: the student's profile, or a retrieved source. */
  readonly origin: 'STUDENT_PROFILE' | 'RETRIEVED_SOURCE' | 'USER_PROVIDED';
  readonly sourceReferenceId?: string;
}

/**
 * Text from outside the system. Carried separately so the prompt can fence it
 * and the implementation can refuse to treat it as instruction.
 */
export interface UntrustedContext {
  readonly label: string;
  readonly text: string;
  readonly sourceUrl?: string;
}

export interface LlmRequest<TOutput> {
  readonly kind: AIJobKind;
  /** Registered prompt id and version, e.g. `email-draft@3`. */
  readonly promptId: string;
  readonly promptVersion: number;
  /** Values the prompt template interpolates. Minimised per NFR-009. */
  readonly variables: Readonly<Record<string, string | number | boolean | null>>;
  readonly grounding: readonly GroundingFact[];
  readonly untrustedContext?: readonly UntrustedContext[];
  /** Output contract. The response is parsed and validated against it. */
  readonly outputSchema: SchemaLike<TOutput>;
  readonly timeoutMs?: number;
  /** Per-call override; otherwise the configured default model. */
  readonly model?: string;
  readonly maxOutputTokens?: number;
}

/** Just enough of a Zod schema for the port to stay free of a Zod dependency. */
export interface SchemaLike<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown };
}

export interface LlmResponse<TOutput> {
  readonly output: TOutput;
  /** SRS 6.4: audit metadata, persisted on the AIJob row. */
  readonly meta: {
    readonly provider: string;
    readonly model: string;
    readonly promptId: string;
    readonly promptVersion: number;
    /** Digest, not the prompt itself (NFR-009). */
    readonly promptDigest: string;
    readonly inputTokens: number | null;
    readonly outputTokens: number | null;
    readonly latencyMs: number;
    readonly attempts: number;
  };
}

export interface LlmPort {
  readonly provider: string;

  /**
   * Runs one call and returns validated output.
   *
   * Throws when the provider fails, the call times out, or the output does not
   * satisfy the schema after the allowed retries. A schema failure is a failure:
   * SRS 11 requires validated structured output, so partial text is not a result.
   */
  complete<TOutput>(request: LlmRequest<TOutput>): Promise<LlmResponse<TOutput>>;

  /** False when no API key is configured, so features can say so plainly. */
  isConfigured(): boolean;
}

export const LLM_PORT = 'LLM_PORT';
