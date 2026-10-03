import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/**
 * NFR-013: every log line, error and queued job carries the correlation id of
 * the request that caused it.
 *
 * The id travels in async-local storage rather than being threaded through
 * every signature, which means a service deep in a call stack can attach it to
 * a job payload without taking the request as an argument.
 */

export const CORRELATION_HEADER = 'x-correlation-id';

interface RequestContext {
  correlationId: string;
  /** Present once the request is authenticated. */
  userId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithCorrelation<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}

export function currentUserId(): string | undefined {
  return storage.getStore()?.userId;
}

/** Attaches the authenticated user to the active context, once auth has run. */
export function setCurrentUserId(userId: string): void {
  const store = storage.getStore();
  if (store) store.userId = userId;
}

/**
 * An inbound correlation id is accepted so a trace can span the web app and the
 * API, but only if it looks like an id. Anything else is replaced — the value
 * ends up in log output, and unvalidated input does not belong there.
 */
export function normaliseCorrelationId(value: unknown): string {
  if (typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value)) return value;
  return randomUUID();
}

export function newCorrelationId(): string {
  return randomUUID();
}
