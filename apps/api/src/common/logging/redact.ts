/**
 * NFR-013: logs carry correlation ids, never secrets.
 *
 * Two layers. `REDACT_PATHS` is pino's own redaction, which covers the shapes
 * pino-http logs automatically (headers, cookies). `redactDeep` covers objects
 * we pass by hand, where a token can hide at any depth — a provider error, an
 * OAuth response, a job payload.
 */

/** Keys whose value is never logged, matched case-insensitively. */
const SENSITIVE_KEYS = [
  'password',
  'passwd',
  'secret',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'apikey',
  'api_key',
  'authorization',
  'auth',
  'cookie',
  'setcookie',
  'sessiontoken',
  'clientsecret',
  'client_secret',
  'privatekey',
  'encryptionkey',
  'backupcodes',
  'otp',
  'mfacode',
  'twofactorsecret',
  'credentials',
  'signature',
];

/**
 * Keys holding message content. SRS 8 and NFR-013 keep email bodies out of the
 * logs entirely — both for privacy and because a hostile email body is exactly
 * the sort of untrusted text that should not be replayed anywhere.
 */
const CONTENT_KEYS = [
  'body',
  'bodytext',
  'bodyhtml',
  'bodypreview',
  'snippet',
  'rawbody',
  'prompt',
];

export const REDACTED = '[redacted]';

/** Paths handed to pino's `redact` option. */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.token',
  'req.body.secret',
  '*.password',
  '*.accessToken',
  '*.refreshToken',
  '*.idToken',
  '*.apiKey',
  '*.clientSecret',
  '*.bodyText',
  '*.bodyHtml',
];

function isSensitiveKey(key: string): boolean {
  const normalised = key.toLowerCase().replace(/[-_\s]/g, '');
  return (
    SENSITIVE_KEYS.some((candidate) => normalised.includes(candidate)) ||
    CONTENT_KEYS.includes(normalised)
  );
}

/**
 * Replaces sensitive values anywhere in a structure. Cycles are handled, depth
 * is capped so a pathological object cannot stall the logger, and the input is
 * never mutated.
 */
export function redactDeep<T>(value: T, maxDepth = 8): T {
  return walk(value, maxDepth, new WeakSet()) as T;
}

function walk(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth <= 0) return '[truncated]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => walk(item, depth - 1, seen));
  }

  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Map || value instanceof Set) return `[${value.constructor.name}]`;
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length}b]`;

  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    output[key] = isSensitiveKey(key) ? REDACTED : walk(item, depth - 1, seen);
  }
  return output;
}

/**
 * Trims a connection string down to something safe to log: host, port and
 * database, with the credentials dropped.
 */
export function safeConnectionString(raw: string): string {
  try {
    const url = new URL(raw);
    const database = url.pathname.replace(/^\//, '');
    return `${url.protocol}//${url.host}${database ? `/${database}` : ''}`;
  } catch {
    return '[unparseable]';
  }
}
