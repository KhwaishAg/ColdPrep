import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  adoptTopicsSchema,
  suggestionAnswerSchema,
  addPlanTopicSchema,
  checklistItemSchema,
  createPlanSchema,
  logStudySchema,
  plansForSchema,
  updateChecklistItemSchema,
  updatePlanSchema,
  updateTopicProgressSchema,
  type AddPlanTopicInput,
  type AdoptTopicsInput,
  type SuggestionAnswerInput,
  type ChecklistItemInput,
  type CreatePlanInput,
  type LogStudyInput,
  type PlansForQuery,
  type UpdateChecklistItemInput,
  type UpdatePlanInput,
  type UpdateTopicProgressInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { PreparationService } from './preparation.service';
import { SuggestionsService } from './suggestions.service';

/** Preparation (FR-060, FR-061). The user id always comes from the session (NFR-007). */
@Controller('preparation')
export class PreparationController {
  constructor(
    private readonly service: PreparationService,
    private readonly suggestions: SuggestionsService,
  ) {}

  /** The hub: overall progress, a bar per category, plans and what is coming up (UI 26). */
  @Get()
  overview(@CurrentUserId() userId: string) {
    return this.service.overview(userId);
  }

  /** Up to three things worth doing today, each with its reason (FR-064). */
  @Get('suggestions')
  suggestionsFor(@CurrentUserId() userId: string) {
    return this.suggestions.list(userId);
  }

  @Post('suggestions/accept')
  acceptSuggestion(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(suggestionAnswerSchema)) body: SuggestionAnswerInput,
  ) {
    return this.suggestions.accept(userId, body.key);
  }

  @Post('suggestions/dismiss')
  @HttpCode(200)
  dismissSuggestion(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(suggestionAnswerSchema)) body: SuggestionAnswerInput,
  ) {
    return this.suggestions.dismiss(userId, body.key);
  }

  @Get('topics')
  topics() {
    return this.service.catalogue();
  }

  /** The plans for a company or an application, for their own pages. */
  @Get('for')
  plansFor(
    @CurrentUserId() userId: string,
    @Query(new ZodPipe(plansForSchema)) query: PlansForQuery,
  ) {
    return this.service.plansFor(userId, query);
  }

  @Post('plans')
  create(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(createPlanSchema)) body: CreatePlanInput,
  ) {
    return this.service.create(userId, body);
  }

  @Get('plans/:id')
  get(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.get(userId, id);
  }

  @Patch('plans/:id')
  update(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updatePlanSchema)) body: UpdatePlanInput,
  ) {
    return this.service.update(userId, id, body);
  }

  @Delete('plans/:id')
  @HttpCode(204)
  remove(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.service.remove(userId, id);
  }

  /** Accepts topics suggested by the student's weaknesses (FR-064, FR-065). */
  @Post('plans/:id/adopt')
  adopt(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(adoptTopicsSchema)) body: AdoptTopicsInput,
  ) {
    return this.service.adoptTopics(userId, id, body);
  }

  @Post('plans/:id/topics')
  addTopic(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(addPlanTopicSchema)) body: AddPlanTopicInput,
  ) {
    return this.service.addTopic(userId, id, body);
  }

  @Patch('progress/:progressId')
  updateTopic(
    @CurrentUserId() userId: string,
    @Param('progressId') progressId: string,
    @Body(new ZodPipe(updateTopicProgressSchema)) body: UpdateTopicProgressInput,
  ) {
    return this.service.updateTopic(userId, progressId, body);
  }

  @Delete('progress/:progressId')
  removeTopic(@CurrentUserId() userId: string, @Param('progressId') progressId: string) {
    return this.service.removeTopic(userId, progressId);
  }

  /** Time studied on one of the plan's topics. */
  @Post('plans/:id/sessions')
  logStudy(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(logStudySchema)) body: LogStudyInput,
  ) {
    return this.service.logStudy(userId, id, body);
  }

  @Post('plans/:id/checklist')
  addChecklist(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(checklistItemSchema)) body: ChecklistItemInput,
  ) {
    return this.service.addChecklist(userId, id, body);
  }

  @Patch('checklist/:itemId')
  updateChecklist(
    @CurrentUserId() userId: string,
    @Param('itemId') itemId: string,
    @Body(new ZodPipe(updateChecklistItemSchema)) body: UpdateChecklistItemInput,
  ) {
    return this.service.updateChecklist(userId, itemId, body);
  }

  @Delete('checklist/:itemId')
  removeChecklist(@CurrentUserId() userId: string, @Param('itemId') itemId: string) {
    return this.service.removeChecklist(userId, itemId);
  }
}
