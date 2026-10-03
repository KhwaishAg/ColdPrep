import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { AuthService } from './auth.service';
import type { RequestWithUser } from '../common/decorators/current-user';

/**
 * Resolves the session cookie into `req.user`, on every request.
 *
 * It runs for public routes too and simply attaches nothing when there is no
 * session: whether a route *requires* a user is the guard's decision, not this
 * middleware's. Keeping resolution and enforcement apart is what lets a route
 * behave differently for a signed-in visitor without a second code path.
 */
@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(private readonly authService: AuthService) {}

  async use(request: RequestWithUser, _response: Response, next: NextFunction): Promise<void> {
    // Better Auth's own routes resolve their session internally, and asking
    // here would be a wasted query on every sign-in attempt.
    if (request.path.startsWith('/auth/')) {
      next();
      return;
    }

    const user = await this.authService.resolveUser(request.headers);
    if (user) request.user = user;

    next();
  }
}
