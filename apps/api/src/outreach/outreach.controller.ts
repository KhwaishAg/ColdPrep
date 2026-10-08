import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ATTACH_MAX_TOTAL_BYTES,
  attachResumeSchema,
  draftRequestSchema,
  sendRequestSchema,
  setRecipientSchema,
  updateDraftSchema,
  type AttachResumeInput,
  type DraftRequest,
  type SendRequestInput,
  type SetRecipientInput,
  type UpdateDraftInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { ValidationError } from '../common/errors';
import { OutreachService } from './outreach.service';

/** The user id always comes from the session (NFR-007). Nothing here sends an email. */
@Controller('outreach')
export class OutreachController {
  constructor(private readonly service: OutreachService) {}

  /** Queues a draft and returns a job id (SRS 6.6). */
  @Post('draft')
  @HttpCode(202)
  start(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(draftRequestSchema)) body: DraftRequest,
  ) {
    return this.service.start(userId, body);
  }

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.service.list(userId);
  }

  @Get(':id')
  get(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.get(userId, id);
  }

  /** The student's own edit, kept as a new version beside the one it came from. */
  @Patch(':id/draft')
  save(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateDraftSchema)) body: UpdateDraftInput,
  ) {
    return this.service.saveDraft(userId, id, body);
  }

  @Post(':id/draft/restore/:version')
  @HttpCode(200)
  restore(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.service.restore(userId, id, version);
  }

  @Patch(':id/recipient')
  recipient(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(setRecipientSchema)) body: SetRecipientInput,
  ) {
    return this.service.setRecipient(userId, id, body);
  }

  /**
   * Step one of a send: everything is checked, and the student is given what they are about
   * to confirm. Sends nothing.
   */
  @Post(':id/send/prepare')
  @HttpCode(200)
  prepare(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.prepareSend(userId, id);
  }

  /**
   * Step two: accepts the confirmation, for exactly the text that was confirmed, and queues
   * the send (FR-026, FR-029). A job id comes back.
   */
  @Post(':id/send')
  @HttpCode(202)
  send(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(sendRequestSchema)) body: SendRequestInput,
  ) {
    return this.service.send(userId, id, body.token);
  }

  /** A file from the student's computer, to go with this email. */
  @Post(':id/attachments')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: ATTACH_MAX_TOTAL_BYTES, files: 1 },
    }),
  )
  attachFile(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
  ) {
    if (!file) throw new ValidationError('Choose a file to attach.');
    return this.service.addFile(userId, id, file);
  }

  /** The student's resume, attached by reference. */
  @Post(':id/attachments/resume')
  attachResume(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(attachResumeSchema)) body: AttachResumeInput,
  ) {
    return this.service.addResume(userId, id, body.resumeId);
  }

  @Delete(':id/attachments/:attachmentId')
  removeAttachment(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.service.removeAttachment(userId, id, attachmentId);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.remove(userId, id);
  }
}
