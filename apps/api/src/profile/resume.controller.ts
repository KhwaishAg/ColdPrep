import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { RESUME_MAX_BYTES, confirmResumeSchema, type ConfirmResumeInput } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ValidationError } from '../common/errors';
import { ZodPipe } from '../common/zod-pipe';
import { ResumeService } from './resume.service';

/**
 * Resume endpoints (FR-005). Uploads are held in memory only long enough to be
 * validated and handed to storage; the cap is enforced by multer itself so an
 * oversized body is rejected before it is buffered.
 */
@Controller('me/resumes')
export class ResumeController {
  constructor(private readonly resumes: ResumeService) {}

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.resumes.list(userId);
  }

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: RESUME_MAX_BYTES, files: 1 },
    }),
  )
  upload(
    @CurrentUserId() userId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string; size: number } | undefined,
  ) {
    if (!file) throw new ValidationError('Choose a file to upload.');
    return this.resumes.upload(userId, file);
  }

  @Get(':id')
  get(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.resumes.get(userId, id);
  }

  @Get(':id/download')
  download(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.resumes.downloadUrl(userId, id);
  }

  /** Queues extraction and returns a job id (NFR-002, SRS §6.6). */
  @Post(':id/extract')
  extract(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.resumes.startExtraction(userId, id);
  }

  /** Writes only what the student confirmed (FR-005). */
  @Post(':id/confirm')
  confirm(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(confirmResumeSchema)) body: ConfirmResumeInput,
  ) {
    return this.resumes.confirm(userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.resumes.remove(userId, id);
  }
}
