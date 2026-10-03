import { Module } from '@nestjs/common';

/**
 * Profile domain (SRS 3.4).
 *
 * Entities: StudentProfile, Skill, Project, Experience, Education, Resume
 *
 * The student knowledge base everything else is matched against. Built in 1.2.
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
export class ProfileModule {}
