import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../generated/prisma';

export { PrismaClient, Prisma } from '../generated/prisma';
export type * from '../generated/prisma';

/**
 * The pg driver adapter Prisma 7 connects through.
 *
 * One place owns the pool settings so the API and the worker cannot drift apart
 * on them. The pool is deliberately small: the API scales horizontally
 * (NFR-010), and many small pools behind a managed Postgres is kinder than a
 * few large ones.
 */
export function createPgAdapter(connectionString: string, poolMax = 10): PrismaPg {
  return new PrismaPg({
    connectionString,
    max: poolMax,
    // Fail fast rather than queueing behind an unavailable database; the health
    // endpoint and the error filter both report that properly.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
}

/** A ready-to-use client, for scripts and the seed. */
export function createPrismaClient(options: {
  connectionString: string;
  log?: Prisma.PrismaClientOptions['log'];
  poolMax?: number;
}): PrismaClient {
  return new PrismaClient({
    adapter: createPgAdapter(options.connectionString, options.poolMax),
    log: options.log,
  });
}

export * from './analytics';
export * from './fit';
export * from './outreach';
export * from './follow-ups';
export * from './privacy';
