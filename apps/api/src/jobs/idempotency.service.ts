import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Prisma } from '@coldprep/db';
import { PrismaService } from '../prisma/prisma.service';
import { currentCorrelationId } from '../common/logging/correlation';

/**
 * NFR-004: idempotency for anything with an external side effect.
 *
 * The problem this solves is specific. A job sends an email, the provider
 * accepts it, and the process dies before the result is written. BullMQ retries.
 * Without a guard the student sends twice — and FR-029 says a failed send must
 * never be recorded as sent, which cuts the other way too.
 *
 * So the record is claimed *before* the effect and completed *after* it:
 *
 *   - no row            -> first attempt, claim it and run
 *   - COMPLETED row     -> replay the stored result, do nothing else
 *   - IN_PROGRESS row   -> another attempt is mid-flight, or one crashed.
 *                          Refuse, and let a human look. Guessing here is how
 *                          double-sends happen.
 *   - FAILED row        -> the effect definitively did not happen, so retry.
 */
@Injectable()
export class IdempotencyService {
  /** Long enough to outlive every queue's retry schedule. */
  private static readonly DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(IdempotencyService.name);
  }

  /**
   * Runs `operation` at most once for `(scope, key)`.
   *
   * A replay returns `{ replayed: true }` with the stored result, so callers can
   * tell "already done" from "just done" — the difference between showing a
   * send confirmation and showing nothing.
   */
  async run<T>(args: {
    userId: string;
    scope: string;
    key: string;
    ttlMs?: number;
    operation: () => Promise<T>;
  }): Promise<{ result: T; replayed: boolean }> {
    const { userId, scope, key } = args;
    const expiresAt = new Date(Date.now() + (args.ttlMs ?? IdempotencyService.DEFAULT_TTL_MS));

    const existing = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key } },
    });

    if (existing?.status === 'COMPLETED') {
      this.logger.info({ scope, key, correlationId: currentCorrelationId() }, 'Replaying result');
      return { result: existing.result as T, replayed: true };
    }

    if (existing?.status === 'IN_PROGRESS') {
      // Deliberately not retried. See the note above: an interrupted attempt
      // may or may not have reached the provider, and assuming either way is
      // worse than stopping.
      throw new InFlightError(scope, key);
    }

    // Claim it. The unique constraint is the lock, so two workers racing here
    // means exactly one wins and the other takes the IN_PROGRESS branch.
    const claimed = await this.prisma.idempotencyRecord.upsert({
      where: { scope_key: { scope, key } },
      create: { userId, scope, key, status: 'IN_PROGRESS', expiresAt },
      update: { status: 'IN_PROGRESS', expiresAt, result: Prisma.DbNull },
    });

    try {
      const result = await args.operation();

      await this.prisma.idempotencyRecord.update({
        where: { id: claimed.id },
        data: {
          status: 'COMPLETED',
          result: (result ?? Prisma.DbNull) as Prisma.InputJsonValue,
        },
      });

      return { result, replayed: false };
    } catch (error) {
      // FAILED means the effect did not happen, so a retry is safe. Only mark
      // it when the operation itself says so; a timeout or a dropped socket
      // leaves the row IN_PROGRESS on purpose.
      if (error instanceof EffectNotAppliedError) {
        await this.prisma.idempotencyRecord.update({
          where: { id: claimed.id },
          data: { status: 'FAILED' },
        });
      }
      throw error;
    }
  }

  /** Removes expired records. Runs from the analytics queue's maintenance pass. */
  async collectExpired(): Promise<number> {
    const { count } = await this.prisma.idempotencyRecord.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return count;
  }
}

/**
 * Thrown when a retry finds an attempt already in flight. Non-retryable on
 * purpose: the queue must not spin on it.
 */
export class InFlightError extends Error {
  constructor(scope: string, key: string) {
    super(`An attempt at ${scope} is already in progress.`);
    this.name = 'InFlightError';
    this.scope = scope;
    this.key = key;
  }
  readonly scope: string;
  readonly key: string;
}

/**
 * Wrap a failure in this when the external effect provably did not happen —
 * a validation error, a 4xx from the provider, a refusal before the request
 * went out. It is what tells the guard a retry is safe.
 */
export class EffectNotAppliedError extends Error {
  constructor(
    message: string,
    readonly underlying?: unknown,
  ) {
    super(message);
    this.name = 'EffectNotAppliedError';
  }
}
