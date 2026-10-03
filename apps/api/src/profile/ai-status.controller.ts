import { Controller, Get } from '@nestjs/common';
import { CurrentUserId } from '../common/decorators/current-user';
import { env } from '../config/config.module';
import { isLlmConfigured } from '../config/env';
import { ProfileService } from './profile.service';

/**
 * Whether AI features can run, so screens can say so plainly instead of
 * offering a button that fails (UI §37, UI §40).
 *
 * Two independent reasons it might not: the deployment has no model key, or the
 * student turned it off. They are reported separately because the fix differs.
 */
@Controller('me/ai-status')
export class AiStatusController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  async status(@CurrentUserId() userId: string) {
    const profile = await this.profile.getProfile(userId);
    return {
      configured: isLlmConfigured(env()),
      enabled: profile.aiEnabled,
      suggestPlans: profile.aiSuggestPlans,
    };
  }
}
