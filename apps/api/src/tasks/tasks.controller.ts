import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  columnSchema,
  completeTaskSchema,
  labelSchema,
  moveTaskSchema,
  reorderColumnsSchema,
  studySessionSchema,
  taskSchema,
  todayQuerySchema,
  updateColumnSchema,
  updateTaskSchema,
  type ColumnInput,
  type CompleteTaskInput,
  type LabelInput,
  type MoveTaskInput,
  type ReorderColumnsInput,
  type StudySessionInput,
  type TaskInput,
  type TodayQuery,
  type UpdateColumnInput,
  type UpdateTaskInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { TasksService } from './tasks.service';

/**
 * Tasks, the weekly board and the Today list (SRS §10, FR-050 to FR-054). The
 * fixed paths come before `:id`, which would otherwise swallow them.
 */
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list(@CurrentUserId() u: string) {
    return this.tasks.list(u);
  }

  @Post()
  create(@CurrentUserId() u: string, @Body(new ZodPipe(taskSchema)) b: TaskInput) {
    return this.tasks.create(u, b);
  }

  @Get('board')
  board(@CurrentUserId() u: string) {
    return this.tasks.board(u);
  }

  @Get('today')
  today(@CurrentUserId() u: string, @Query(new ZodPipe(todayQuerySchema)) q: TodayQuery) {
    return this.tasks.today(u, q);
  }

  @Get('topics')
  topics() {
    return this.tasks.topics();
  }

  // ---- labels ----

  @Get('labels')
  labels(@CurrentUserId() u: string) {
    return this.tasks.listLabels(u);
  }

  @Post('labels')
  createLabel(@CurrentUserId() u: string, @Body(new ZodPipe(labelSchema)) b: LabelInput) {
    return this.tasks.createLabel(u, b);
  }

  @Delete('labels/:id')
  @HttpCode(204)
  async removeLabel(@CurrentUserId() u: string, @Param('id') id: string) {
    await this.tasks.removeLabel(u, id);
  }

  // ---- study sessions (FR-054) ----

  @Post('study-sessions')
  logSession(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(studySessionSchema)) b: StudySessionInput,
  ) {
    return this.tasks.logSession(u, b);
  }

  @Get('study-sessions')
  sessions(@CurrentUserId() u: string, @Query('days') days?: string) {
    return this.tasks.listSessions(u, Number(days) || 28);
  }

  // ---- columns (FR-050) ----

  @Post('columns')
  addColumn(@CurrentUserId() u: string, @Body(new ZodPipe(columnSchema)) b: ColumnInput) {
    return this.tasks.addColumn(u, b);
  }

  @Post('columns/reorder')
  @HttpCode(200)
  reorderColumns(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(reorderColumnsSchema)) b: ReorderColumnsInput,
  ) {
    return this.tasks.reorderColumns(u, b.ids);
  }

  @Patch('columns/:id')
  updateColumn(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateColumnSchema)) b: UpdateColumnInput,
  ) {
    return this.tasks.updateColumn(u, id, b);
  }

  @Delete('columns/:id')
  removeColumn(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.tasks.removeColumn(u, id);
  }

  // ---- one task ----

  @Get(':id')
  get(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.tasks.get(u, id);
  }

  @Patch(':id')
  update(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateTaskSchema)) b: UpdateTaskInput,
  ) {
    return this.tasks.update(u, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUserId() u: string, @Param('id') id: string) {
    await this.tasks.remove(u, id);
  }

  /** FR-053: drop a card into a column, between two others. */
  @Post(':id/move')
  @HttpCode(200)
  move(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(moveTaskSchema)) b: MoveTaskInput,
  ) {
    return this.tasks.move(u, id, b);
  }

  @Post(':id/complete')
  @HttpCode(200)
  complete(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(completeTaskSchema)) b: CompleteTaskInput,
  ) {
    return this.tasks.complete(u, id, b.done);
  }
}
