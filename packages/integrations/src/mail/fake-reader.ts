import { ProviderError, type ProviderName } from '../errors';
import { atDomain, type InboundMail, type MailReader } from './reader';

/**
 * An in-memory mailbox for tests. It holds messages and answers the same two questions a
 * real provider does; it can be told to fail the next read, so "a failed sync is recorded
 * and retried without duplicating anything" is proven rather than assumed.
 */
export class FakeReader implements MailReader {
  private messages: InboundMail[] = [];
  private failures: ProviderError[] = [];
  /** What was asked, for tests that check the sync stays within its remit. */
  readonly asked: { thread?: string; domains?: readonly string[]; since?: Date }[] = [];

  constructor(readonly provider: ProviderName = 'GOOGLE') {}

  /** Puts a message in the mailbox. */
  deliver(message: InboundMail): void {
    this.messages.push(message);
  }

  clear(): void {
    this.messages = [];
  }

  failNext(kind: ProviderError['kind'], count = 1): void {
    this.failures = Array.from(
      { length: count },
      () => new ProviderError(this.provider, kind, undefined, 'inbox'),
    );
  }

  private maybeFail(): void {
    const failure = this.failures.shift();
    if (failure) throw failure;
  }

  threadMessages(_accessToken: string, threadId: string): Promise<InboundMail[]> {
    this.asked.push({ thread: threadId });
    try {
      this.maybeFail();
    } catch (error) {
      return Promise.reject(error);
    }
    return Promise.resolve(
      this.messages
        .filter((m) => m.providerThreadId === threadId)
        .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime()),
    );
  }

  fromDomains(
    _accessToken: string,
    domains: readonly string[],
    since: Date,
  ): Promise<InboundMail[]> {
    this.asked.push({ domains, since });
    try {
      this.maybeFail();
    } catch (error) {
      return Promise.reject(error);
    }
    return Promise.resolve(
      this.messages
        .filter((m) => m.sentAt >= since && atDomain(m.fromEmail, domains))
        .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime()),
    );
  }
}
