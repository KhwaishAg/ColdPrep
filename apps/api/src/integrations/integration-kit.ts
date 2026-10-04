import { Injectable } from '@nestjs/common';
import {
  OAuthStateSigner,
  TokenCipher,
  TokenManager,
  createCalendarRegistry,
  createOAuthRegistry,
  type CalendarRegistry,
  type OAuthRegistry,
  type ProviderCredentials,
} from '@coldprep/integrations';
import { env } from '../config/config.module';
import { isGoogleConfigured, isMicrosoftConfigured } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Everything the integrations code needs, built once from the environment
 * (NFR-005: secrets come from the environment, never from source).
 *
 * One class so a test can replace the whole thing with fake providers in a single
 * `overrideProvider`, which is how the connect, sync and disconnect paths are
 * proven without a network.
 */
@Injectable()
export class IntegrationKit {
  readonly cipher: TokenCipher;
  readonly signer: OAuthStateSigner;
  readonly oauth: OAuthRegistry;
  readonly calendars: CalendarRegistry;
  readonly tokens: TokenManager;

  constructor(prisma: PrismaService) {
    const e = env();
    const credentials: ProviderCredentials = {
      ...(isGoogleConfigured(e)
        ? {
            google: {
              clientId: e.GOOGLE_CLIENT_ID,
              clientSecret: e.GOOGLE_CLIENT_SECRET,
              redirectUri: e.GOOGLE_REDIRECT_URI,
            },
          }
        : {}),
      ...(isMicrosoftConfigured(e)
        ? {
            microsoft: {
              clientId: e.MICROSOFT_CLIENT_ID,
              clientSecret: e.MICROSOFT_CLIENT_SECRET,
              tenantId: e.MICROSOFT_TENANT_ID,
              redirectUri: e.MICROSOFT_REDIRECT_URI,
            },
          }
        : {}),
    };

    this.cipher = TokenCipher.fromBase64(e.ENCRYPTION_KEY);
    this.signer = new OAuthStateSigner(e.ENCRYPTION_KEY);
    this.oauth = createOAuthRegistry(credentials);
    this.calendars = createCalendarRegistry(credentials);
    this.tokens = new TokenManager(prisma, this.cipher, this.oauth);
  }
}
