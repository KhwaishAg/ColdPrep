import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { setCurrentUserId } from '../logging/correlation';

/**
 * The authenticated user, as attached to the request by the auth layer.
 *
 * Phase 0 defines the contract; step 1.1 supplies the session provider that
 * fills it. Nothing reads `req.user` directly — everything goes through
 * `@CurrentUser()` and `AuthenticatedGuard`, so when 1.1 lands there is one
 * place to change.
 */
export interface AuthenticatedUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

export type RequestWithUser = Request & { user?: AuthenticatedUser };

/**
 * Injects the authenticated user. Throws rather than returning undefined: a
 * handler that reads the current user and gets nothing would otherwise query
 * with `userId: undefined`, which in Prisma matches every row (NFR-007).
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      throw new UnauthorizedException('Sign in to continue.');
    }
    return request.user;
  },
);

/** Shorthand for the common case of needing only the id. */
export const CurrentUserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      throw new UnauthorizedException('Sign in to continue.');
    }
    return request.user.id;
  },
);

/**
 * Requires a signed-in user. Applied globally in 1.1, with public routes opted
 * out explicitly, so a new endpoint is protected by default rather than by
 * remembering to protect it.
 */
@Injectable()
export class AuthenticatedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      throw new UnauthorizedException('Sign in to continue.');
    }
    // Puts the user id on every log line for the rest of the request (NFR-013).
    setCurrentUserId(request.user.id);
    return true;
  }
}
