import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { SystemMailer } from '@coldprep/integrations';
import { fromNodeHeaders } from 'better-auth/node';
import type { IncomingHttpHeaders } from 'node:http';
import { PrismaService } from '../prisma/prisma.service';
import { SYSTEM_MAILER } from './system-mailer.token';
import { type AuthInstance, createAuth } from './auth.config';
import type { AuthenticatedUser } from '../common/decorators/current-user';

/**
 * The one way the rest of the API reaches the auth layer.
 *
 * Everything else sees a resolved `AuthenticatedUser` or nothing. That keeps
 * the auth library behind a single seam — NFR-014 applies to it as much as to
 * a provider adapter — and means the fallback in SRS §3.2 stays a real option.
 */
@Injectable()
export class AuthService implements OnModuleInit {
  private instance!: AuthInstance;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SYSTEM_MAILER) private readonly mailer: SystemMailer,
  ) {}

  onModuleInit(): void {
    this.instance = createAuth(this.prisma, this.mailer);
  }

  /** The handler mounted on `/auth/*`. */
  get auth(): AuthInstance {
    return this.instance;
  }

  /**
   * Resolves the session cookie on a request.
   *
   * Returns `null` rather than throwing when there is no valid session: the
   * caller decides whether that is an error, and public routes exist.
   */
  async resolveUser(headers: IncomingHttpHeaders): Promise<AuthenticatedUser | null> {
    try {
      const session = await this.instance.api.getSession({
        headers: fromNodeHeaders(headers),
      });

      if (!session?.user) return null;

      return {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      };
    } catch {
      // A malformed or expired cookie is an unauthenticated request, not a
      // server error. Logging it at error level would fill the log with noise
      // every time a session lapses.
      return null;
    }
  }
}
