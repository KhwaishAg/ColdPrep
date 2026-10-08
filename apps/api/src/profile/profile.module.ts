import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';
import { ResumeController } from './resume.controller';
import { ResumeService } from './resume.service';
import { S3ObjectStorage } from './adapters/s3-object-storage';
import { OBJECT_STORAGE_PORT } from './adapters/object-storage.port';
import { AiStatusController } from './ai-status.controller';

/**
 * Profile domain (SRS 3.4): the student knowledge base everything else is
 * matched against (FR-002 to FR-005).
 *
 * Storage is injected as a port (NFR-014); only this module chooses the S3
 * implementation.
 */
@Module({
  controllers: [ProfileController, ResumeController, AiStatusController],
  providers: [
    ProfileService,
    ResumeService,
    S3ObjectStorage,
    { provide: OBJECT_STORAGE_PORT, useExisting: S3ObjectStorage },
  ],
  exports: [ProfileService, OBJECT_STORAGE_PORT],
})
export class ProfileModule {}
