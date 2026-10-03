import { All, Controller, Req, Res } from '@nestjs/common';
import { toNodeHandler } from 'better-auth/node';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { Public } from '../common/decorators/public';

/**
 * Mounts Better Auth's own routes under `/auth/*` — sign up, sign in, sign out,
 * password reset, email verification and two-factor (FR-001, SRS §8.2).
 *
 * The route is public in the sense that the global guard does not require a
 * session: signing in is how you get one. Better Auth does its own origin
 * checking, rate limiting and credential validation behind this.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @All('*splat')
  async handle(@Req() request: Request, @Res() response: Response): Promise<void> {
    await toNodeHandler(this.authService.auth)(request, response);
  }
}
