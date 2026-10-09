import { Global, Module } from '@nestjs/common';
import { OwnershipService } from './ownership.service';
import { AuditService } from '../audit/audit.service';
import { ScanService } from './scan.service';

/**
 * Cross-cutting services every domain module needs: ownership checks (NFR-007)
 * and the audit trail (SRS 8.2).
 */
@Global()
@Module({
  providers: [OwnershipService, AuditService, ScanService],
  exports: [OwnershipService, AuditService, ScanService],
})
export class CommonModule {}
