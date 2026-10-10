import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ApiError } from '@coldprep/shared';
import { CORRELATION_HEADER, currentCorrelationId } from '../logging/correlation';
import { redactDeep } from '../logging/redact';
import { DomainError, RateLimitedError } from '../errors';
import { MetricsService } from '../../observability/metrics.service';

/**
 * The single exit for every unhandled error.
 *
 * Two jobs. Outwards: one body shape (`ApiError`) with a human message and the
 * correlation id, so the web app has one error renderer and the student has
 * something to quote. Inwards: the full error, redacted, in the log.
 *
 * Internal detail never crosses the boundary. A Prisma constraint violation
 * becomes "That already exists", not a column name.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @Inject(PinoLogger) private readonly logger: PinoLogger,
    private readonly metrics: MetricsService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const correlationId =
      currentCorrelationId() ??
      (request as Request & { id?: string }).id ??
      (request.headers[CORRELATION_HEADER] as string) ??
      'unknown';

    const { status, code, message, details } = translate(exception);

    const body: ApiError = {
      statusCode: status,
      code,
      message,
      correlationId,
      ...(details ? { details } : {}),
      timestamp: new Date().toISOString(),
    };

    const context = {
      correlationId,
      code,
      statusCode: status,
      method: request.method,
      path: request.url?.split('?')[0],
      err: redactDeep(exception),
    };

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.metrics.error(code);
      this.logger.error(context, message);
    } else {
      this.logger.warn(context, message);
    }

    if (exception instanceof RateLimitedError) {
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    }
    response.status(status).header(CORRELATION_HEADER, correlationId).json(body);
  }
}

interface Translated {
  status: number;
  code: string;
  message: string;
  details?: Record<string, string[]>;
}

function translate(exception: unknown): Translated {
  // Errors the domain raised on purpose, with a message written for the user.
  if (exception instanceof DomainError) {
    return {
      status: exception.status,
      code: exception.code,
      message: exception.message,
      details: exception.details,
    };
  }

  if (exception instanceof ZodError) {
    const details: Record<string, string[]> = {};
    for (const issue of exception.issues) {
      const key = issue.path.join('.') || '_';
      (details[key] ??= []).push(issue.message);
    }
    return {
      status: HttpStatus.BAD_REQUEST,
      code: 'VALIDATION_FAILED',
      message: 'Some of those details need another look.',
      details,
    };
  }

  if (exception instanceof HttpException) {
    const payload = exception.getResponse();
    const status = exception.getStatus();
    const message =
      typeof payload === 'string'
        ? payload
        : ((payload as { message?: string | string[] }).message ?? exception.message);

    return {
      status,
      code: httpCodeFor(status),
      message: Array.isArray(message) ? message.join(' ') : message,
    };
  }

  if (isPrismaKnownError(exception)) {
    return translatePrisma(exception);
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'INTERNAL_ERROR',
    // UI 40: say what happened and what to do, without the stack trace.
    message: 'Something went wrong on our side. Nothing was lost — try that again.',
  };
}

function httpCodeFor(status: number): string {
  const map: Record<number, string> = {
    400: 'BAD_REQUEST',
    401: 'UNAUTHENTICATED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    413: 'PAYLOAD_TOO_LARGE',
    415: 'UNSUPPORTED_MEDIA_TYPE',
    422: 'UNPROCESSABLE',
    429: 'RATE_LIMITED',
    503: 'SERVICE_UNAVAILABLE',
  };
  return map[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED');
}

interface PrismaKnownError {
  code: string;
  meta?: { target?: string[] | string; cause?: string };
}

function isPrismaKnownError(exception: unknown): exception is PrismaKnownError {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'code' in exception &&
    typeof (exception as { code: unknown }).code === 'string' &&
    /^P\d{4}$/.test((exception as { code: string }).code)
  );
}

/**
 * Prisma error codes, mapped to statuses and user-facing wording. The column
 * names in `meta` stay in the log and out of the response.
 */
function translatePrisma(error: PrismaKnownError): Translated {
  switch (error.code) {
    case 'P2002':
      return {
        status: HttpStatus.CONFLICT,
        code: 'ALREADY_EXISTS',
        message: 'You already have that one.',
      };
    case 'P2003':
    case 'P2014':
      return {
        status: HttpStatus.CONFLICT,
        code: 'RELATION_CONFLICT',
        message: 'Something else still depends on that. Remove the link first.',
      };
    case 'P2025':
      return {
        status: HttpStatus.NOT_FOUND,
        code: 'NOT_FOUND',
        message: 'That is not there any more.',
      };
    case 'P1001':
    case 'P1002':
      return {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'DATABASE_UNAVAILABLE',
        message: 'Cannot reach the database right now. Try again in a moment.',
      };
    default:
      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        code: 'DATABASE_ERROR',
        message: 'Something went wrong saving that. Nothing was lost — try again.',
      };
  }
}
