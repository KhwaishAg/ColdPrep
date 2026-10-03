import { Global, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { Request, Response } from 'express';
import { env } from '../../config/config.module';
import { CORRELATION_HEADER, normaliseCorrelationId, runWithCorrelation } from './correlation';
import { REDACT_PATHS } from './redact';

/**
 * Structured logging (NFR-013).
 *
 * Global, and it re-exports `LoggerModule`, so any provider can inject
 * `PinoLogger` and call `setContext` without importing logging first. The
 * named `@InjectPinoLogger(Context.name)` form is deliberately not used:
 * nestjs-pino collects those providers when `forRoot` runs, which is before
 * the decorated classes load, so the token does not exist yet.
 *
 * JSON in every environment except local development, where pretty output is
 * worth the readability. Request logs are deliberately thin: method, path,
 * status, duration and the correlation id. No bodies, no query strings with
 * personal data, no headers beyond the few named below.
 */
@Global()
@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env().LOG_LEVEL,
        redact: { paths: REDACT_PATHS, censor: '[redacted]' },

        // The correlation id is minted here and reused by the HTTP log line,
        // every application log inside the request, and any job it queues.
        genReqId: (req, res) => {
          const id = normaliseCorrelationId(req.headers[CORRELATION_HEADER]);
          res.setHeader(CORRELATION_HEADER, id);
          return id;
        },

        customProps: (req) => ({ correlationId: (req as Request & { id: string }).id }),

        serializers: {
          req: (req: Request & { id: string }) => ({
            id: req.id,
            method: req.method,
            // Path only. A query string can carry identifiers we would rather
            // not persist in log storage.
            path: req.url?.split('?')[0],
            remoteAddress: req.ip,
          }),
          res: (res: Response) => ({ statusCode: res.statusCode }),
        },

        customLogLevel: (_req, res, error) => {
          if (error || res.statusCode >= 500) return 'error';
          if (res.statusCode >= 400) return 'warn';
          return 'info';
        },

        customSuccessMessage: (req, res) =>
          `${req.method} ${req.url?.split('?')[0]} ${res.statusCode}`,
        customErrorMessage: (req, res) =>
          `${req.method} ${req.url?.split('?')[0]} ${res.statusCode}`,

        autoLogging: {
          // The health endpoint is polled by the platform; logging it drowns
          // out everything else.
          ignore: (req) => req.url === '/health' || req.url === '/health/live',
        },

        transport:
          env().NODE_ENV === 'development'
            ? {
                target: 'pino-pretty',
                options: {
                  colorize: true,
                  singleLine: true,
                  translateTime: 'HH:MM:ss.l',
                  ignore: 'pid,hostname,req,res',
                  messageFormat: '{correlationId} {msg}',
                },
              }
            : undefined,
      },

      // Puts every request inside the async-local context, so services can
      // reach the correlation id without it being passed down by hand.
      forRoutes: ['*'],
      assignResponse: true,
    }),
  ],
  exports: [LoggerModule],
})
export class LoggingModule {}

/**
 * Express middleware that opens the async-local context. Registered before the
 * pino middleware in main.ts so the id is available to everything downstream.
 */
export function correlationMiddleware(req: Request, res: Response, next: () => void): void {
  const correlationId = normaliseCorrelationId(req.headers[CORRELATION_HEADER]);
  res.setHeader(CORRELATION_HEADER, correlationId);
  (req as Request & { id: string }).id = correlationId;
  runWithCorrelation({ correlationId }, next);
}
