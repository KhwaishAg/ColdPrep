import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient, createPgAdapter } from '@coldprep/db';
import { PinoLogger } from 'nestjs-pino';
import { env } from '../config/config.module';
import { safeConnectionString } from '../common/logging/redact';

/**
 * Prisma's own warnings and errors are emitted as events rather than written to
 * stdout, so they go through the structured logger with the request's
 * correlation id like everything else (NFR-013).
 *
 * Declaring the log configuration as a const and threading it through the
 * `PrismaClient` generic is what makes `$on('error', ...)` typed — passing the
 * array inline loses the inference and the event payload degrades to `never`.
 *
 * Query-level logging is deliberately absent: a query log carries parameter
 * values, which is exactly what must not reach log storage.
 */
type LogConfig = [{ emit: 'event'; level: 'error' }, { emit: 'event'; level: 'warn' }];

const LOG_CONFIG: LogConfig = [
  { emit: 'event', level: 'error' },
  { emit: 'event', level: 'warn' },
];

/**
 * The client's options, as a type. Prisma narrows the constructor argument to
 * the keys of its generic, so the adapter has to appear here too.
 */
interface PrismaOptions {
  adapter: ReturnType<typeof createPgAdapter>;
  log: LogConfig;
}

@Injectable()
export class PrismaService
  extends PrismaClient<PrismaOptions>
  implements OnModuleInit, OnModuleDestroy
{
  constructor(private readonly logger: PinoLogger) {
    super({
      adapter: createPgAdapter(env().DATABASE_URL),
      log: LOG_CONFIG,
    });

    // Tags every line this service logs, so Prisma's output is attributable.
    this.logger.setContext(PrismaService.name);
  }

  async onModuleInit(): Promise<void> {
    this.$on('error', (event) => {
      this.logger.error({ target: event.target }, event.message);
    });
    this.$on('warn', (event) => {
      this.logger.warn({ target: event.target }, event.message);
    });

    await this.$connect();
    this.logger.info(
      { database: safeConnectionString(env().DATABASE_URL) },
      'Database connection established',
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** A cheap round trip, for the health endpoint. */
  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }
}
