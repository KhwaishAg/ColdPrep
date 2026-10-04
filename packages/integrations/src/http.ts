import { ProviderError, classifyStatus, type ProviderName } from './errors';

/**
 * The one way this package talks to a provider.
 *
 * A timeout on every call (a hung provider cannot pin a worker), network
 * failures turned into a `ProviderError` the retry policy understands, and a
 * clear rule about what is allowed to escape: the status, never the body.
 * Tokens travel only in the `Authorization` header or a form body and are never
 * part of a message or a URL.
 */
export interface HttpOptions {
  /** Injected in tests; the global `fetch` otherwise. */
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

export async function providerRequest(
  provider: ProviderName,
  url: string,
  init: RequestInit,
  options: HttpOptions = {},
): Promise<Response> {
  const doFetch = options.fetchImpl ?? fetch;
  try {
    return await doFetch(url, {
      ...init,
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    });
  } catch {
    throw new ProviderError(provider, 'NETWORK');
  }
}

/** Throws a classified error for a non-2xx response; passes a 2xx through. */
export async function ensureOk(provider: ProviderName, response: Response): Promise<Response> {
  if (response.ok) return response;
  let hint = '';
  try {
    hint = (await response.text()).slice(0, 400);
  } catch {
    // The classification falls back to the status alone.
  }
  throw new ProviderError(provider, classifyStatus(response.status, hint), response.status);
}

export async function providerJson<T>(
  provider: ProviderName,
  url: string,
  init: RequestInit,
  options: HttpOptions = {},
): Promise<T> {
  const response = await ensureOk(provider, await providerRequest(provider, url, init, options));
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ProviderError(provider, 'SERVER', response.status);
  }
}

export function formBody(values: Record<string, string>): {
  body: string;
  headers: Record<string, string>;
} {
  return {
    body: new URLSearchParams(values).toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
  };
}

export function bearer(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
}
