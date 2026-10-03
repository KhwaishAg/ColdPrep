import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { setCurrentUserId } from '../logging/correlation';
import { IS_PUBLIC_KEY } from './public';

/**
 * The authenticated user, attached to the request by `AuthMiddleware`.
 *
 * Nothing reads `req.user` directly — everything goes through `@CurrentUser()`
 * and `AuthenticatedGuard`, so there is one place that decides what counts as
 * signed in.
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
 * Requires a signed-in user.
 *
 * Registered globally in `app.module.ts`, with public routes opting out via
 * `@Public()`. Protected-by-default is the point: a new endpoint is covered
 * the moment it exists, rather than when someone remembers to guard it
 * (NFR-007).
 */
@Injectable()
export class AuthenticatedGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      throw new UnauthorizedException('Sign in to continue.');
    }

    // Puts the user id on every log line for the rest of the request (NFR-013).
    setCurrentUserId(request.user.id);
    return true;
  }
}
