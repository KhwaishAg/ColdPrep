import { ForbiddenException, Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/config.module';

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF, in depth (SRS 8.2). The session is a cookie, so a page on another site could make a
 * browser send a request with it. Three things already stand in the way: the cookie is
 * `SameSite=lax`, CORS allows only the web app's origins, and the API reads JSON only, which a
 * plain form cannot send without a preflight. This is the fourth, and the one that does not rely
 * on any of the others being configured right: a request that changes something is refused when
 * the browser says it came from somewhere that is not ColdPrep, by `Origin` or `Sec-Fetch-Site`.
 *
 * A request with neither header is not from a browser page (a script, a test, the worker's own
 * calls) and is let through to the session check, which is what stops it.
 */
@Injectable()
export class OriginGuardMiddleware implements NestMiddleware {
  use(request: Request, _response: Response, next: NextFunction): void {
    if (!UNSAFE.has(request.method) || request.path.startsWith('/auth')) {
      next();
      return;
    }
    const allowed = new Set([...env().WEB_ORIGIN, env().API_ORIGIN]);
    const origin = request.headers.origin;
    const site = request.headers['sec-fetch-site'];
    if (typeof origin === 'string' && !allowed.has(origin)) {
      throw new ForbiddenException('That request did not come from ColdPrep.');
    }
    if (typeof site === 'string' && site === 'cross-site' && typeof origin !== 'string') {
      throw new ForbiddenException('That request did not come from ColdPrep.');
    }
    next();
  }
}
