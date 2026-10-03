import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  educationSchema,
  experienceSchema,
  projectSchema,
  studentSkillSchema,
  targetRoleSchema,
  updateProfileSchema,
  type EducationInput,
  type ExperienceInput,
  type ProjectInput,
  type StudentProfileInput,
  type StudentSkillInput,
  type TargetRoleInput,
} from '@coldprep/shared';
import { z } from 'zod';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { ProfileService } from './profile.service';

const onboardingSchema = z.object({
  step: z.coerce.number().int().min(1).max(5),
  completed: z.boolean().default(false),
});
const aiPreferencesSchema = z.object({
  aiEnabled: z.boolean().optional(),
  aiSuggestPlans: z.boolean().optional(),
});

/**
 * The placement profile API (FR-002 to FR-004). Every route is behind the
 * global session guard, and every service call takes the user id from the
 * session — never from the request — so there is no parameter a caller could
 * change to reach someone else's data (NFR-007).
 */
@Controller('me')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get('profile')
  get(@CurrentUserId() userId: string) {
    return this.profile.getProfile(userId);
  }

  @Patch('profile')
  update(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(updateProfileSchema)) body: Partial<StudentProfileInput>,
  ) {
    return this.profile.updateProfile(userId, body);
  }

  @Get('profile/summary')
  summary(@CurrentUserId() userId: string) {
    return this.profile.summary(userId);
  }

  @Get('profile/history')
  history(@CurrentUserId() userId: string, @Query('limit') limit?: string) {
    return this.profile.history(userId, Number(limit) || 50);
  }

  @Put('profile/onboarding')
  onboarding(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(onboardingSchema)) body: z.infer<typeof onboardingSchema>,
  ) {
    return this.profile.setOnboarding(userId, body.step, body.completed);
  }

  /** UI §30 AI Preferences. */
  @Patch('profile/ai-preferences')
  async aiPreferences(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(aiPreferencesSchema)) body: z.infer<typeof aiPreferencesSchema>,
  ) {
    await this.profile.getProfile(userId);
    return this.profile.setAiPreferences(userId, body);
  }

  // education
  @Get('education') listEducation(@CurrentUserId() u: string) {
    return this.profile.listEducation(u);
  }
  @Post('education') addEducation(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(educationSchema)) b: EducationInput,
  ) {
    return this.profile.addEducation(u, b);
  }
  @Put('education/:id') updateEducation(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(educationSchema)) b: EducationInput,
  ) {
    return this.profile.updateEducation(u, id, b);
  }
  @Delete('education/:id') @HttpCode(204) removeEducation(
    @CurrentUserId() u: string,
    @Param('id') id: string,
  ) {
    return this.profile.removeEducation(u, id);
  }

  // projects
  @Get('projects') listProjects(@CurrentUserId() u: string) {
    return this.profile.listProjects(u);
  }
  @Post('projects') addProject(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(projectSchema)) b: ProjectInput,
  ) {
    return this.profile.addProject(u, b);
  }
  @Put('projects/:id') updateProject(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(projectSchema)) b: ProjectInput,
  ) {
    return this.profile.updateProject(u, id, b);
  }
  @Delete('projects/:id') @HttpCode(204) removeProject(
    @CurrentUserId() u: string,
    @Param('id') id: string,
  ) {
    return this.profile.removeProject(u, id);
  }

  // experience
  @Get('experiences') listExperiences(@CurrentUserId() u: string) {
    return this.profile.listExperiences(u);
  }
  @Post('experiences') addExperience(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(experienceSchema)) b: ExperienceInput,
  ) {
    return this.profile.addExperience(u, b);
  }
  @Put('experiences/:id') updateExperience(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(experienceSchema)) b: ExperienceInput,
  ) {
    return this.profile.updateExperience(u, id, b);
  }
  @Delete('experiences/:id') @HttpCode(204) removeExperience(
    @CurrentUserId() u: string,
    @Param('id') id: string,
  ) {
    return this.profile.removeExperience(u, id);
  }

  // target roles
  @Get('target-roles') listTargetRoles(@CurrentUserId() u: string) {
    return this.profile.listTargetRoles(u);
  }
  @Post('target-roles') addTargetRole(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(targetRoleSchema)) b: TargetRoleInput,
  ) {
    return this.profile.addTargetRole(u, b);
  }
  @Delete('target-roles/:id') @HttpCode(204) removeTargetRole(
    @CurrentUserId() u: string,
    @Param('id') id: string,
  ) {
    return this.profile.removeTargetRole(u, id);
  }

  // skills
  @Get('skills') listSkills(@CurrentUserId() u: string) {
    return this.profile.listSkills(u);
  }
  @Post('skills') upsertSkill(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(studentSkillSchema)) b: StudentSkillInput,
  ) {
    return this.profile.upsertSkill(u, b);
  }
  @Delete('skills/:id') @HttpCode(204) removeSkill(
    @CurrentUserId() u: string,
    @Param('id') id: string,
  ) {
    return this.profile.removeSkill(u, id);
  }
}
