import { Body, Controller, Delete, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import type { ProviderName } from '@coldprep/integrations';
import { CurrentUserId } from '../common/decorators/current-user';
import { ValidationError } from '../common/errors';
import { env } from '../config/config.module';
import { IntegrationsService } from './integrations.service';

const providerParam = z
  .string()
  .transform((value) => value.toUpperCase())
  .pipe(z.enum(['GOOGLE', 'MICROSOFT']));

function parseProvider(value: string): ProviderName {
  const parsed = providerParam.safeParse(value);
  if (!parsed.success) throw new ValidationError('That is not a provider ColdPrep connects to.');
  return parsed.data;
}

/** `GET/POST/DELETE /integrations/:provider` (SRS §10). */
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get()
  list(@CurrentUserId() u: string) {
    return this.integrations.list(u);
  }

  /**
   * Returns the provider's consent URL; the web app navigates to it. `capability` says what
   * is being connected: the calendar (the default) or sending email.
   */
  @Post(':provider/connect')
  connect(
    @CurrentUserId() u: string,
    @Param('provider') provider: string,
    @Body() body: { capability?: string } = {},
  ) {
    const capability = body?.capability === 'MAIL_SEND' ? 'MAIL_SEND' : 'CALENDAR';
    return this.integrations.startConnect(u, parseProvider(provider), capability);
  }

  /**
   * Where the provider sends the browser back. It answers with a redirect to
   * Settings, because the student is looking at a page navigation, not reading an
   * API response. The session cookie still identifies them (a top-level GET), and
   * the signed state proves the flow is theirs.
   */
  @Get(':provider/callback')
  async callback(
    @CurrentUserId() u: string,
    @Param('provider') provider: string,
    @Query() query: { code?: string; state?: string; error?: string },
    @Res() res: Response,
  ): Promise<void> {
    const name = parseProvider(provider);
    const result = await this.integrations.completeConnect(u, name, query);
    const base = `${env().WEB_ORIGIN[0] ?? 'http://localhost:3000'}/settings`;
    // Back to the part of Settings the student came from.
    const section = result.capability === 'MAIL_SEND' ? 'email' : 'calendar';
    const target = result.ok
      ? `${base}?section=${section}&connected=${name.toLowerCase()}`
      : `${base}?section=${section}&connect_error=${result.reason ?? 'failed'}&provider=${name.toLowerCase()}`;
    res.redirect(302, target);
  }

  @Get(':provider/calendar')
  calendar(@CurrentUserId() u: string, @Param('provider') provider: string) {
    return this.integrations.describeCalendar(u, parseProvider(provider));
  }

  @Delete(':provider')
  disconnect(@CurrentUserId() u: string, @Param('provider') provider: string) {
    return this.integrations.disconnect(u, parseProvider(provider));
  }
}
