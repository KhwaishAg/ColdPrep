/**
 * Provider failures, classified once (SRS 7, NFR-004).
 *
 * The classification is what the retry policy runs on: a rate limit or an outage
 * is worth retrying with backoff, a revoked permission is not, and nothing is
 * gained by hammering a provider that has said no. `userMessage` is a sentence
 * written for the student (UI 40); the provider's own response body never
 * reaches a screen or a log (NFR-013).
 */
export type ProviderErrorKind = 'AUTH' | 'RATE_LIMIT' | 'SERVER' | 'NETWORK' | 'CLIENT' | 'CONFIG';

export type ProviderName = 'GOOGLE' | 'MICROSOFT';

const NAMES: Record<ProviderName, string> = { GOOGLE: 'Google', MICROSOFT: 'Microsoft' };

export type ProviderPurpose = 'calendar' | 'email' | 'inbox';

export class ProviderError extends Error {
  readonly retryable: boolean;
  readonly userMessage: string;

  constructor(
    readonly provider: ProviderName,
    readonly kind: ProviderErrorKind,
    readonly status?: number,
    readonly purpose: ProviderPurpose = 'calendar',
  ) {
    super(`${provider} ${kind}${status ? ` (${status})` : ''}`);
    this.name = 'ProviderError';
    this.retryable = kind === 'RATE_LIMIT' || kind === 'SERVER' || kind === 'NETWORK';
    const name = NAMES[provider];
    this.userMessage =
      purpose === 'inbox'
        ? {
            AUTH: `${name} no longer lets ColdPrep read your replies. Reconnect it in Settings.`,
            RATE_LIMIT: `${name} is limiting how often ColdPrep can check your inbox. It will try again.`,
            SERVER: `${name} had a problem on its side. ColdPrep will check your inbox again.`,
            NETWORK: `ColdPrep could not reach ${name} to check your inbox. It will try again.`,
            CLIENT: `${name} did not accept the request to read your inbox.`,
            CONFIG: `${name} is not set up on this ColdPrep yet.`,
          }[kind]
        : purpose === 'email'
          ? {
              AUTH: `${name} no longer lets ColdPrep send email for you. Reconnect it in Settings.`,
              RATE_LIMIT: `${name} is limiting how fast email can be sent right now. Nothing was sent.`,
              SERVER: `${name} had a problem, and ColdPrep cannot tell whether the email went. Check your Sent folder before trying again.`,
              NETWORK: `ColdPrep lost its connection to ${name}, and cannot tell whether the email went. Check your Sent folder before trying again.`,
              CLIENT: `${name} did not accept that email, and nothing was sent.`,
              CONFIG: `${name} is not set up on this ColdPrep yet.`,
            }[kind]
          : {
              AUTH: `${name} no longer lets ColdPrep use your calendar. Reconnect it in Settings.`,
              RATE_LIMIT: `${name} is busy right now. ColdPrep will try again.`,
              SERVER: `${name} had a problem on its side. ColdPrep will try again.`,
              NETWORK: `ColdPrep could not reach ${name}. It will try again.`,
              CLIENT: `${name} did not accept that. Your event is saved in ColdPrep.`,
              CONFIG: `${name} is not set up on this ColdPrep yet.`,
            }[kind];
  }
}

/**
 * Maps an HTTP status (and, for Google's 403, the reason in the body) to a kind.
 * `bodyHint` is only ever inspected, never stored or shown.
 */
export function classifyStatus(status: number, bodyHint = ''): ProviderErrorKind {
  if (status === 401) return 'AUTH';
  if (status === 403) {
    return /rate|quota|limit/i.test(bodyHint) ? 'RATE_LIMIT' : 'AUTH';
  }
  if (status === 408 || status === 429) return 'RATE_LIMIT';
  if (status >= 500) return 'SERVER';
  return 'CLIENT';
}
