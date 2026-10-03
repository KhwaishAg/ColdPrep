import { Module } from '@nestjs/common';

/**
 * Identity domain (SRS 3.4).
 *
 * Entities: User, Session, ConnectedAccount
 *
 * Authentication, sessions and provider connections. Built in 1.1 (auth) and 2.2 (connections).
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class IdentityModule {}
