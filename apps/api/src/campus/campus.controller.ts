import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  campusEventSchema,
  confirmRuleSchema,
  createDriveSchema,
  driveListQuerySchema,
  eligibilityRuleSchema,
  processStageSchema,
  renameStageSchema,
  stageOutcomeSchema,
  updateCampusEventSchema,
  updateDriveSchema,
  type CampusEventInput,
  type ConfirmRuleInput,
  type CreateDriveInput,
  type DriveListQuery,
  type EligibilityRuleInput,
  type ProcessStageInput,
  type RenameStageInput,
  type StageOutcomeInput,
  type UpdateCampusEventInput,
  type UpdateDriveInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { CampusService } from './campus.service';

/** On-campus drives, eligibility, events and stage results (FR-010 to FR-015). */
@Controller('campus')
export class CampusController {
  constructor(private readonly campus: CampusService) {}

  @Get('summary')
  summary(@CurrentUserId() u: string) {
    return this.campus.summary(u);
  }

  @Get('drives')
  list(@CurrentUserId() u: string, @Query(new ZodPipe(driveListQuerySchema)) q: DriveListQuery) {
    return this.campus.list(u, q);
  }

  @Post('drives')
  create(@CurrentUserId() u: string, @Body(new ZodPipe(createDriveSchema)) b: CreateDriveInput) {
    return this.campus.create(u, b);
  }

  @Get('drives/:id')
  get(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.campus.get(u, id);
  }

  @Patch('drives/:id')
  update(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(updateDriveSchema)) b: UpdateDriveInput,
  ) {
    return this.campus.update(u, id, b);
  }

  @Delete('drives/:id')
  @HttpCode(204)
  async remove(@CurrentUserId() u: string, @Param('id') id: string) {
    await this.campus.remove(u, id);
  }

  // ---- eligibility ---------------------------------------------------------

  @Post('drives/:id/eligibility')
  @HttpCode(200)
  recheck(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.campus.recheck(u, id);
  }

  @Post('drives/:id/rules')
  addRule(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(eligibilityRuleSchema)) b: EligibilityRuleInput,
  ) {
    return this.campus.addRule(u, id, b);
  }

  @Patch('rules/:ruleId')
  updateRule(
    @CurrentUserId() u: string,
    @Param('ruleId') ruleId: string,
    @Body(new ZodPipe(eligibilityRuleSchema)) b: EligibilityRuleInput,
  ) {
    return this.campus.updateRule(u, ruleId, b);
  }

  @Post('rules/:ruleId/confirm')
  @HttpCode(200)
  confirmRule(
    @CurrentUserId() u: string,
    @Param('ruleId') ruleId: string,
    @Body(new ZodPipe(confirmRuleSchema)) b: ConfirmRuleInput,
  ) {
    return this.campus.confirmRule(u, ruleId, b.confirmed);
  }

  @Delete('rules/:ruleId')
  removeRule(@CurrentUserId() u: string, @Param('ruleId') ruleId: string) {
    return this.campus.removeRule(u, ruleId);
  }

  // ---- process stages ------------------------------------------------------

  @Post('drives/:id/stages')
  addStage(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(processStageSchema)) b: ProcessStageInput,
  ) {
    return this.campus.addStage(u, id, b);
  }

  @Patch('stages/:stageId')
  renameStage(
    @CurrentUserId() u: string,
    @Param('stageId') stageId: string,
    @Body(new ZodPipe(renameStageSchema)) b: RenameStageInput,
  ) {
    return this.campus.renameStage(u, stageId, b);
  }

  /** FR-013. A result, or a correction of one (FR-015). */
  @Post('stages/:stageId/outcome')
  @HttpCode(200)
  setOutcome(
    @CurrentUserId() u: string,
    @Param('stageId') stageId: string,
    @Body(new ZodPipe(stageOutcomeSchema)) b: StageOutcomeInput,
  ) {
    return this.campus.setOutcome(u, stageId, b);
  }

  @Delete('stages/:stageId')
  removeStage(@CurrentUserId() u: string, @Param('stageId') stageId: string) {
    return this.campus.removeStage(u, stageId);
  }

  // ---- events --------------------------------------------------------------

  @Post('drives/:id/events')
  addEvent(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(campusEventSchema)) b: CampusEventInput,
  ) {
    return this.campus.addEvent(u, id, b);
  }

  @Patch('events/:eventId')
  updateEvent(
    @CurrentUserId() u: string,
    @Param('eventId') eventId: string,
    @Body(new ZodPipe(updateCampusEventSchema)) b: UpdateCampusEventInput,
  ) {
    return this.campus.updateEvent(u, eventId, b);
  }

  @Delete('events/:eventId')
  removeEvent(@CurrentUserId() u: string, @Param('eventId') eventId: string) {
    return this.campus.removeEvent(u, eventId);
  }
}
