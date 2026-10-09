import { HttpStatus } from '@nestjs/common';

/**
 * Errors the domain raises deliberately.
 *
 * A `DomainError` carries a status, a stable code and a message already written
 * for the student (UI 40). Anything else that reaches the exception filter is
 * treated as a bug and gets a generic message, because an unplanned error has
 * no wording anyone checked.
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number = HttpStatus.BAD_REQUEST,
    readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  constructor(what = 'That') {
    super('NOT_FOUND', `${what} is not there any more.`, HttpStatus.NOT_FOUND);
  }
}

/**
 * NFR-007. Deliberately indistinguishable from a 404 to the caller: telling
 * someone a resource exists but is not theirs is itself a leak.
 */
export class ForbiddenError extends DomainError {
  constructor(what = 'That') {
    super('NOT_FOUND', `${what} is not there any more.`, HttpStatus.NOT_FOUND);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super('ALREADY_EXISTS', message, HttpStatus.CONFLICT);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: Record<string, string[]>) {
    super('VALIDATION_FAILED', message, HttpStatus.BAD_REQUEST, details);
  }
}

/**
 * A provider (Gmail, Graph, calendar, LLM) failed. SRS 7: a provider outage
 * must not corrupt local state, so callers catch this and leave their data
 * alone rather than writing a half state.
 */
export class ProviderError extends DomainError {
  constructor(
    readonly provider: string,
    message: string,
    readonly retryable = true,
  ) {
    super('PROVIDER_FAILED', message, HttpStatus.SERVICE_UNAVAILABLE);
  }
}

/** Something is not configured yet — a step later in the build, or a missing key. */
export class NotConfiguredError extends DomainError {
  constructor(what: string) {
    super(
      'NOT_CONFIGURED',
      `${what} is not connected yet. You can set it up in Settings.`,
      HttpStatus.PRECONDITION_FAILED,
    );
  }
}

/** SRS 8.2: asked for too much too fast. Says which limit and when it frees up. */
export class RateLimitedError extends DomainError {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super('RATE_LIMITED', message, HttpStatus.TOO_MANY_REQUESTS);
  }
}
