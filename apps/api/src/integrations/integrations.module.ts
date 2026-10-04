import { Module } from '@nestjs/common';
import { IntegrationKit } from './integration-kit';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';

/**
 * Connected accounts and provider OAuth (SRS §10, NFR-006, NFR-014).
 *
 * Provider specifics live in `@coldprep/integrations` behind ports; this module
 * owns the student-facing flow and the stored connection. Mail (4.1) connects
 * through the same service.
 */
@Module({
  controllers: [IntegrationsController],
  providers: [IntegrationKit, IntegrationsService],
  exports: [IntegrationKit, IntegrationsService],
})
export class IntegrationsModule {}
