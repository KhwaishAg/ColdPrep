import type { ProviderName } from '../errors';
import { isValidAddress } from './mime';
import {
  MailSendError,
  type MailProvider,
  type ProviderMailInput,
  type ProviderMailResult,
  type SendOutcome,
} from './types';

type Script =
  | { kind: 'reject'; error: MailSendError }
  /** The provider delivered the email and the answer was lost on the way back. */
  | { kind: 'deliver-then-lose' };

/**
 * An in-memory mailbox for tests. It records what was "sent", and can be told to refuse
 * a send, to fail without a clear answer, or to deliver and then lose the answer, which
 * is how "a transient failure does not create a false sent state" and "an unclear
 * failure is never silently retried" are proven rather than assumed.
 */
export class FakeMail implements MailProvider {
  readonly sent: { input: ProviderMailInput; result: ProviderMailResult }[] = [];
  readonly calls: ProviderMailInput[] = [];
  private scripts: Script[] = [];
  private counter = 0;

  constructor(readonly provider: ProviderName = 'GOOGLE') {}

  /** The next send is refused. `UNKNOWN` outcomes are for outages and lost connections. */
  failNext(kind: 'AUTH' | 'CLIENT' | 'RATE_LIMIT' | 'SERVER' | 'NETWORK', count = 1): void {
    const outcome: SendOutcome = kind === 'SERVER' || kind === 'NETWORK' ? 'UNKNOWN' : 'NOT_SENT';
    this.scripts = Array.from({ length: count }, () => ({
      kind: 'reject' as const,
      error: new MailSendError(this.provider, kind, outcome, kind === 'AUTH' ? 401 : 503),
    }));
  }

  loseNextAnswer(): void {
    this.scripts = [{ kind: 'deliver-then-lose' }];
  }

  send(_accessToken: string, input: ProviderMailInput): Promise<ProviderMailResult> {
    this.calls.push(input);
    if (input.to.length === 0 || !input.to.every(isValidAddress)) {
      return Promise.reject(new MailSendError(this.provider, 'CLIENT', 'NOT_SENT', 400));
    }
    const script = this.scripts.shift();
    if (script?.kind === 'reject') return Promise.reject(script.error);

    this.counter += 1;
    const id = `fake-msg-${this.provider.toLowerCase()}-${this.counter}`;
    const result: ProviderMailResult = {
      providerMessageId: id,
      // A follow-up stays in the conversation it follows.
      providerThreadId: input.thread?.providerThreadId ?? `fake-thread-${this.counter}`,
      sentAt: new Date(),
    };
    this.sent.push({ input, result });
    if (script?.kind === 'deliver-then-lose') {
      return Promise.reject(new MailSendError(this.provider, 'NETWORK', 'UNKNOWN'));
    }
    return Promise.resolve(result);
  }
}
