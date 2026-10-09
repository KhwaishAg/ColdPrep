import { Global, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { createSystemMailer } from '@coldprep/integrations';
import { env } from '../config/config.module';
import { AuthService } from './auth.service';
import { SYSTEM_MAILER } from './system-mailer.token';
import { AuthController } from './auth.controller';
import { AuthMiddleware } from './auth.middleware';
import { SessionController } from './session.controller';

/**
 * Identity domain (SRS §3.4).
 *
 * Entities: User, Session, ConnectedAccount.
 *
 * Authentication, sessions and the audit trail around them (FR-001, SRS §8.2).
 * Provider connections join in step 2.2.
 *
 * Global because `AuthService` is what the session middleware runs on, and
 * that middleware applies to every route.
 */
@Global()
@Module({
  controllers: [AuthController, SessionController],
  providers: [
    AuthService,
    {
      provide: SYSTEM_MAILER,
      useFactory: () =>
        createSystemMailer({ url: env().SYSTEM_MAIL_URL, from: env().SYSTEM_MAIL_FROM }),
    },
  ],
  exports: [AuthService],
})
export class IdentityModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(AuthMiddleware).forRoutes('*');
  }
}
