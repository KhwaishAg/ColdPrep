import type { ApiError } from '@coldprep/shared';

/**
 * The one way the web app talks to the API.
 *
 * `credentials: 'include'` is what carries the session cookie across the two
 * origins. A correlation id is generated per request and sent along, so a
 * problem the student reports can be traced through the API logs (NFR-013).
 *
 * Failures throw `ApiRequestError`, which carries the server's `ApiError` body
 * — the message is already written for a person (UI §40), so callers can show
 * it rather than inventing their own wording.
 */

const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(body?.message ?? 'That did not work. Try again.');
    this.name = 'ApiRequestError';
  }

  /** True when signing in again would fix it. */
  get isUnauthenticated(): boolean {
    return this.status === 401;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_ORIGIN}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'x-correlation-id': correlationId(),
      ...init.headers,
    },
  });

  if (!response.ok) {
    throw new ApiRequestError(response.status, await safeJson<ApiError>(response));
  }

  // 204 and friends have no body to parse.
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

async function safeJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** Matches the format the API accepts; anything else it replaces. */
function correlationId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A write to the API. Thin on purpose: errors come back as `ApiRequestError`. */
export function apiSend<T = unknown>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  return apiFetch<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

/** Field-level messages from a 400, keyed by path, for putting next to inputs. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiRequestError) || !error.body?.details) return {};
  return Object.fromEntries(Object.entries(error.body.details).map(([k, v]) => [k, v[0] ?? '']));
}
