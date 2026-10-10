import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { env } from './config/config.module';
import { correlationMiddleware } from './common/logging/logging.module';
import { CORRELATION_HEADER } from './common/logging/correlation';

/**
 * API bootstrap.
 *
 * The environment is validated before anything else, so a missing secret stops
 * the process here rather than surfacing as a 500 later (NFR-005).
 */
async function bootstrap(): Promise<void> {
  const config = env();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    // Body parsing is registered by hand below, because the auth handler
    // needs the raw stream.
    bodyParser: false,
  });

  app.useLogger(app.get(Logger));

  // Opens the async-local correlation context. Registered first so every log
  // line in the request, including the HTTP one, carries the id (NFR-013).
  app.use(correlationMiddleware);

  app.use(
    helmet({
      // The API serves JSON only; a CSP here would only confuse the browser
      // about a document it never renders. The web app sets its own.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  app.use(cookieParser());

  // SRS 8.2: strict CORS. An exact-origin allowlist, with credentials, because
  // the session is a cookie. No wildcard — a wildcard and credentials cannot
  // coexist, and silently dropping one of them is how CSRF holes appear.
  app.enableCors({
    origin: config.WEB_ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', CORRELATION_HEADER, 'Idempotency-Key'],
    exposedHeaders: [CORRELATION_HEADER],
    maxAge: 86_400,
  });

  // Express trusts the platform's proxy for `req.ip`, which the rate limiter
  // and the audit trail both record.
  app.set('trust proxy', 1);

  /*
   * JSON only (SRS §6.6), and deliberately not applied to `/auth`.
   *
   * Better Auth reads the request body itself from the raw stream. If Express
   * has already consumed it, every sign-in hangs waiting for a body that has
   * gone — so the parser skips those routes and they are parsed downstream.
   *
   * The 1 MB cap is well above any legitimate payload; file uploads get
   * multipart handling in step 1.2, not this parser.
   */
  const parseJson = json({ limit: '1mb' });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (request.path.startsWith('/auth')) {
      next();
      return;
    }
    parseJson(request, response, next);
  });

  app.enableShutdownHooks();

  await app.listen(config.API_PORT, '0.0.0.0');

  app
    .get(Logger)
    .log(
      `ColdPrep API listening on ${config.API_ORIGIN} (${config.NODE_ENV}), ` +
        `web origins: ${config.WEB_ORIGIN.join(', ')}`,
    );
}

// A rejection nobody handled is a bug: say so in the structured log and keep serving. An exception
// nobody can reason about ends the process, which the platform restarts.
process.on('unhandledRejection', (reason) => {
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'unhandled rejection',
      err: reason instanceof Error ? reason.message : String(reason),
      time: new Date().toISOString(),
    }),
  );
});
process.on('uncaughtException', (error) => {
  console.error(
    JSON.stringify({
      level: 'fatal',
      msg: 'uncaught exception',
      err: error.message,
      time: new Date().toISOString(),
    }),
  );
  process.exit(1);
});

void bootstrap().catch((error: unknown) => {
  // The logger may not exist yet, so this is the one place console is correct.
  console.error('[api] failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
