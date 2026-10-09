import { Inject, Injectable } from '@nestjs/common';
import { createId } from '@paralleldrive/cuid2';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import {
  RESUME_ALLOWED_TYPES,
  RESUME_MAX_BYTES,
  detectAttachmentKind,
  fileRisk,
  skillSlug,
  type ConfirmResumeInput,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { AuditService } from '../audit/audit.service';
import { ScanService } from '../common/scan.service';
import { env } from '../config/config.module';
import { isLlmConfigured } from '../config/env';
import {
  NotConfiguredError,
  NotFoundError,
  ValidationError,
  ConflictError,
} from '../common/errors';
import { OBJECT_STORAGE_PORT, type ObjectStoragePort } from './adapters/object-storage.port';
import { ProfileService } from './profile.service';

/**
 * Resume upload, text extraction and the confirm-before-save import (FR-005).
 *
 * The rule that shapes everything here: **nothing reaches the profile until the
 * student confirms it.** Extraction results sit on the `Resume` row, are shown
 * for review, and only what comes back through `confirm` is written.
 */
@Injectable()
export class ResumeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    private readonly profile: ProfileService,
    private readonly scan: ScanService,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  list(userId: string) {
    return this.prisma.resume.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        label: true,
        fileName: true,
        sizeBytes: true,
        isPrimary: true,
        scanStatus: true,
        extractedAt: true,
        confirmedAt: true,
        createdAt: true,
      },
    });
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.resume.findFirst({
      where: { id, userId },
      select: {
        id: true,
        label: true,
        fileName: true,
        sizeBytes: true,
        extraction: true,
        extractedAt: true,
        confirmedAt: true,
        extractionJobId: true,
        createdAt: true,
      },
    });
    if (!row) throw new NotFoundError('That resume');
    return row;
  }

  /**
   * SRS §7: restricted by size and type. The declared MIME type is not trusted —
   * the file's own leading bytes decide, so a renamed executable is refused.
   * Malware scanning is not available in this deployment and is recorded as
   * such rather than implied (`scanStatus`).
   */
  async upload(userId: string, file: { buffer: Buffer; originalname: string; size: number }) {
    if (file.size > RESUME_MAX_BYTES) {
      throw new ValidationError(
        `That file is too large. Keep resumes under ${RESUME_MAX_BYTES / 1024 / 1024} MB.`,
      );
    }

    const detected = detectAttachmentKind(file.buffer);
    const kind = detected === 'pdf' || detected === 'docx' ? detected : null;
    if (!kind) {
      throw new ValidationError('Upload a PDF or a Word (.docx) file.');
    }
    const risk = fileRisk(file.buffer, kind);
    if (risk) throw new ValidationError(risk);
    const scanStatus = await this.scan.check(file.buffer);

    const text = await extractText(file.buffer, kind);
    if (text.trim().length < 40) {
      throw new ValidationError(
        'We could not read any text in that file. If it is a scan, export it from your editor as a text PDF.',
      );
    }

    const contentType = kind === 'pdf' ? RESUME_ALLOWED_TYPES[0] : RESUME_ALLOWED_TYPES[1];
    // Prefixed with the owner id, so keys are unguessable and a listing cannot cross accounts.
    const key = `resumes/${userId}/${createId()}.${kind === 'pdf' ? 'pdf' : 'docx'}`;
    await this.storage.put({ key, body: file.buffer, contentType });

    const isFirst = (await this.prisma.resume.count({ where: { userId } })) === 0;
    const row = await this.prisma.resume.create({
      data: {
        userId,
        label: file.originalname.replace(/\.[^.]+$/, '').slice(0, 80) || 'Resume',
        fileName: file.originalname.slice(0, 200),
        mimeType: contentType,
        sizeBytes: file.size,
        storageKey: key,
        scanStatus,
        isPrimary: isFirst,
        textContent: text.slice(0, 60_000),
      },
      select: { id: true, label: true, fileName: true, sizeBytes: true },
    });

    await this.profile.log(userId, 'resume', row.id, `Uploaded resume: ${row.fileName}`);
    return row;
  }

  /** Queues extraction (NFR-002) and returns a job id immediately. */
  async startExtraction(userId: string, id: string) {
    const config = env();
    if (!isLlmConfigured(config)) {
      throw new NotConfiguredError('The AI service');
    }

    const profile = await this.profile.getProfile(userId);
    if (!profile.aiEnabled) {
      throw new ConflictError('AI features are turned off in Settings → AI Preferences.');
    }

    const resume = await this.prisma.resume.findFirst({
      where: { id, userId },
      select: { id: true, textContent: true },
    });
    if (!resume) throw new NotFoundError('That resume');
    if (!resume.textContent) throw new ValidationError('That resume has no readable text.');

    return this.jobs.enqueue({
      queue: 'ai',
      name: 'resume-extraction',
      userId,
      data: { kind: 'RESUME_EXTRACTION', resumeId: resume.id },
      idempotencyKey: `resume-extraction:${resume.id}:${Date.now()}`,
      progressMessage: 'Reading your resume...',
    });
  }

  /**
   * FR-005: writes only what the student confirmed. Skills arrive with the
   * proficiency they accepted, and — per FR-003 — with no evidence links yet,
   * which is what lets the profile flag them as unsupported until they add some.
   */
  async confirm(userId: string, id: string, input: ConfirmResumeInput) {
    const resume = await this.prisma.resume.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!resume) throw new NotFoundError('That resume');

    const result = await this.prisma.$transaction(async (tx) => {
      let skills = 0;
      for (const item of input.skills) {
        const slug = skillSlug(item.name);
        if (!slug) continue;
        const skill =
          (await tx.skill.findFirst({
            where: { OR: [{ slug }, { aliases: { has: item.name.toLowerCase() } }] },
          })) ??
          (await tx.skill.create({
            data: { slug, name: item.name, category: 'TOOL', aliases: [] },
          }));
        await tx.studentSkill.upsert({
          where: { userId_skillId: { userId, skillId: skill.id } },
          create: { userId, skillId: skill.id, proficiency: item.proficiency },
          update: { proficiency: item.proficiency },
        });
        skills += 1;
      }

      for (const p of input.projects) {
        await tx.project.create({ data: { userId, ...p } });
      }
      for (const e of input.experiences) {
        await tx.experience.create({ data: { userId, ...e } });
      }
      for (const ed of input.education) {
        await tx.education.create({ data: { userId, ...ed } });
      }

      await tx.resume.update({ where: { id }, data: { confirmedAt: new Date() } });
      return {
        skills,
        projects: input.projects.length,
        experiences: input.experiences.length,
        education: input.education.length,
      };
    });

    await this.profile.log(
      userId,
      'resume',
      id,
      `Imported from resume: ${result.skills} skills, ${result.projects} projects, ${result.experiences} experiences`,
      result,
      'RESUME_IMPORT',
    );
    return result;
  }

  async remove(userId: string, id: string) {
    const row = await this.prisma.resume.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundError('That resume');

    await this.prisma.resume.delete({ where: { id } });
    // Best effort: the row is the source of truth, and an orphaned object is
    // harmless compared with a row pointing at a file that is gone.
    await this.storage.delete(row.storageKey).catch(() => undefined);

    await this.audit.record({
      userId,
      action: 'RESOURCE_DELETED',
      entityType: 'Resume',
      entityId: id,
    });
  }

  /** A short-lived link to the original file. */
  async downloadUrl(userId: string, id: string): Promise<{ url: string }> {
    const row = await this.prisma.resume.findFirst({
      where: { id, userId },
      select: { storageKey: true },
    });
    if (!row) throw new NotFoundError('That resume');
    return { url: await this.storage.signedUrl(row.storageKey, 5 * 60) };
  }
}

async function extractText(buffer: Buffer, kind: 'pdf' | 'docx'): Promise<string> {
  try {
    if (kind === 'pdf') {
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        return (await parser.getText()).text;
      } finally {
        await parser.destroy();
      }
    }
    return (await mammoth.extractRawText({ buffer })).value;
  } catch {
    throw new ValidationError('That file could not be opened. Try exporting it again.');
  }
}
