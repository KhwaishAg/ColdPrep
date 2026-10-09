import { Body, Controller, Get, Header, Param, Post, StreamableFile } from '@nestjs/common';
import { deleteAccountSchema, type DeleteAccountInput } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { PrivacyService } from './privacy.service';

/** Settings → Data Export and Delete Account (SRS 8.2, UI 30). */
@Controller('me/privacy')
export class PrivacyController {
  constructor(private readonly service: PrivacyService) {}

  @Get('exports')
  exports(@CurrentUserId() userId: string) {
    return this.service.exports(userId);
  }

  @Post('exports')
  requestExport(@CurrentUserId() userId: string) {
    return this.service.requestExport(userId);
  }

  /** A personal file: never cached, never inline. */
  @Get('exports/:id/download')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'application/json; charset=utf-8')
  async download(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<StreamableFile> {
    const file = await this.service.download(userId, id);
    return new StreamableFile(file.body, {
      type: 'application/json',
      disposition: `attachment; filename="${file.fileName}"`,
    });
  }

  @Post('delete-account')
  deleteAccount(
    @CurrentUserId() userId: string,
    @Body(new ZodPipe(deleteAccountSchema)) body: DeleteAccountInput,
  ) {
    return this.service.deleteAccount(userId, body);
  }
}
