import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  applicationListQuerySchema,
  changeStageSchema,
  createApplicationSchema,
  noteSchema,
  type ApplicationListQuery,
  type ChangeStageInput,
  type CreateApplicationInput,
  type NoteInput,
  MAX_IMPORT_CHARS,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { ApplicationImportService } from './application-import.service';
import { ApplicationService } from './application.service';

const archiveSchema = z.object({ isArchived: z.boolean() });
const importSchema = z.object({
  csv: z.string().min(1, 'Choose a file first.').max(MAX_IMPORT_CHARS),
});

/** Applications and their event-backed history (FR-015, NFR-015). */
@Controller('applications')
export class ApplicationController {
  constructor(
    private readonly applications: ApplicationService,
    private readonly imports: ApplicationImportService,
  ) {}

  /** What importing a spreadsheet would do, row by row. Changes nothing. */
  @Post('import/preview')
  @HttpCode(200)
  importPreview(@CurrentUserId() u: string, @Body(new ZodPipe(importSchema)) b: { csv: string }) {
    return this.imports.preview(u, b.csv);
  }

  @Post('import')
  @HttpCode(201)
  importSheet(@CurrentUserId() u: string, @Body(new ZodPipe(importSchema)) b: { csv: string }) {
    return this.imports.commit(u, b.csv);
  }

  @Get()
  list(
    @CurrentUserId() u: string,
    @Query(new ZodPipe(applicationListQuerySchema)) q: ApplicationListQuery,
  ) {
    return this.applications.list(u, q);
  }

  @Post()
  create(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(createApplicationSchema)) b: CreateApplicationInput,
  ) {
    return this.applications.create(u, b);
  }

  @Get(':id')
  get(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.applications.get(u, id);
  }

  /** POST /applications/:id/events in SRS §10 — a stage change is an event. */
  @Post(':id/events')
  @HttpCode(201)
  changeStage(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(changeStageSchema)) b: ChangeStageInput,
  ) {
    return this.applications.changeStage(u, id, b);
  }

  @Post(':id/notes')
  addNote(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(noteSchema)) b: NoteInput,
  ) {
    return this.applications.addNote(u, id, b);
  }

  @Patch(':id/archive')
  archive(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(archiveSchema)) b: z.infer<typeof archiveSchema>,
  ) {
    return this.applications.setArchived(u, id, b.isArchived);
  }
}
