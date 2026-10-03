import type { NextFunction, Response } from 'express';
import type { PrismaService } from '../prisma/prisma.service';
import type { RequestWithUser } from './decorators/current-user';
import { env } from '../config/config.module';

/**
 * A stand-in for the session layer until step 1.1 builds real authentication.
 *
 * Phase 0 ships the job-status endpoint and the ownership plumbing, both of
 * which need an authenticated user to be demonstrable. Rather than leave them
 * unreachable, development can attach the seeded demo user.
 *
 * Three guards, all required:
 *   - NODE_ENV must be `development`
 *   - ALLOW_DEV_AUTH must be explicitly true (it defaults to false)
 *   - the user must already exist in the database
 *
 * It is never registered in production, and step 1.1 deletes this file. The
 * deviation is recorded in docs/DECISIONS.md.
 */
export function createDevAuthMiddleware(prisma: PrismaService) {
  let warned = false;

  return async function devAuth(
    request: RequestWithUser,
    _response: Response,
    next: NextFunction,
  ): Promise<void> {
    const config = env();

    if (config.NODE_ENV !== 'development' || !config.ALLOW_DEV_AUTH) {
      next();
      return;
    }

    if (!warned) {
      warned = true;
      // Loud on purpose: this bypasses authentication.
      console.warn(
        '[dev-auth] ALLOW_DEV_AUTH is on. Every request runs as %s. ' +
          'Never set this outside local development.',
        config.DEV_AUTH_EMAIL,
      );
    }

    try {
      const user = await prisma.user.findUnique({
        where: { email: config.DEV_AUTH_EMAIL },
        select: { id: true, email: true, name: true },
      });
      if (user) request.user = user;
    } catch {
      // A database that is not up yet must not break the health endpoint.
    }

    next();
  };
}
