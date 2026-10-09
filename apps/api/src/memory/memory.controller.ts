import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  createRoundSchema,
  lessonSchema,
  questionSchema,
  roundsForSchema,
  updateLessonSchema,
  updateQuestionSchema,
  updateRoundSchema,
  updateWeaknessSchema,
  weaknessSchema,
  type CreateRoundInput,
  type LessonInput,
  type QuestionInput,
  type RoundsForQuery,
  type UpdateLessonInput,
  type UpdateQuestionInput,
  type UpdateRoundInput,
  type UpdateWeaknessInput,
  type WeaknessInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { MemoryService } from './memory.service';

/** Placement Memory (FR-062, FR-063). The user id always comes from the session (NFR-007). */
@Controller('memory')
export class MemoryController {
  constructor(private readonly service: MemoryService) {}

  /** The page: rounds, repeated weaknesses and the rounds waiting to be recorded (UI 27). */
  @Get()
  overview(@CurrentUserId() userId: string) {
    return this.service.overview(userId);
  }

  /** Rounds that have passed with no record, for the prompt on the dashboard. */
  @Get('due')
  due(@CurrentUserId() userId: string) {
    return this.service.due(userId);
  }

  /** The rounds recorded for one application, for its own page. */
  @Get('for')
  forApplication(
    @CurrentUserId() userId: string,
    @Query(new ZodPipe(roundsForSchema)) query: RoundsForQuery,
  ) {
    return this.service.forApplication(userId, query);
  }

  @Post('rounds')
  createRound(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(createRoundSchema)) body: CreateRoundInput,
  ) {
    return this.service.createRound(userId, body);
  }

  @Get('rounds/:id')
  getRound(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.getRound(userId, id);
  }

  @Patch('rounds/:id')
  updateRound(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateRoundSchema)) body: UpdateRoundInput,
  ) {
    return this.service.updateRound(userId, id, body);
  }

  @Delete('rounds/:id')
  @HttpCode(204)
  deleteRound(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.deleteRound(userId, id);
  }

  @Post('rounds/:id/questions')
  addQuestion(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(questionSchema)) body: QuestionInput,
  ) {
    return this.service.addQuestion(userId, id, body);
  }

  @Patch('questions/:id')
  updateQuestion(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateQuestionSchema)) body: UpdateQuestionInput,
  ) {
    return this.service.updateQuestion(userId, id, body);
  }

  @Delete('questions/:id')
  removeQuestion(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.removeQuestion(userId, id);
  }

  @Post('rounds/:id/lessons')
  addLesson(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(lessonSchema)) body: LessonInput,
  ) {
    return this.service.addLesson(userId, id, body);
  }

  @Patch('lessons/:id')
  updateLesson(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateLessonSchema)) body: UpdateLessonInput,
  ) {
    return this.service.updateLesson(userId, id, body);
  }

  @Delete('lessons/:id')
  removeLesson(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.removeLesson(userId, id);
  }

  @Post('weaknesses')
  addWeakness(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(weaknessSchema)) body: WeaknessInput,
  ) {
    return this.service.addWeakness(userId, body);
  }

  @Patch('weaknesses/:id')
  updateWeakness(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateWeaknessSchema)) body: UpdateWeaknessInput,
  ) {
    return this.service.updateWeakness(userId, id, body);
  }

  @Delete('weaknesses/:id')
  @HttpCode(204)
  removeWeakness(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.removeWeakness(userId, id);
  }

  /** Takes a weakness off one round, keeping it wherever else it came up. */
  @Delete('rounds/:id/weaknesses/:weaknessId')
  removeFromRound(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('weaknessId') weaknessId: string,
  ) {
    return this.service.removeFromRound(userId, id, weaknessId);
  }
}
