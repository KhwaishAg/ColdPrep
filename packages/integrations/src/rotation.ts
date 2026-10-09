import type { PrismaClient } from '@coldprep/db';
import type { TokenCipher } from './crypto';
import { PURPOSE } from './tokens';

export interface RotationResult {
  /** Accounts re-encrypted with the current key. */
  rotated: number;
  /** Accounts already on the current key. */
  alreadyCurrent: number;
  /** Accounts that could not be read with any key held, and were left as they are. */
  failed: number;
}

/**
 * Re-encrypts every connected account's tokens with the current key (SRS 8.2, NFR-006).
 *
 * Idempotent and safe to stop: each account is rewritten on its own, in one update that changes
 * the ciphertext and the key version together, so an interrupted run leaves every account
 * readable. An account that cannot be read with any key held is left alone and counted, never
 * overwritten, and nothing here logs a token or a key.
 */
export async function rotateTokenEncryption(
  prisma: Pick<PrismaClient, 'connectedAccount'>,
  cipher: TokenCipher,
  options: { batchSize?: number } = {},
): Promise<RotationResult> {
  const result: RotationResult = { rotated: 0, alreadyCurrent: 0, failed: 0 };
  const batchSize = options.batchSize ?? 100;
  let cursor: string | undefined;

  for (;;) {
    const rows = await prisma.connectedAccount.findMany({
      orderBy: { id: 'asc' },
      take: batchSize,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: { id: true, accessToken: true, refreshToken: true, keyVersion: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]?.id;

    for (const row of rows) {
      if (row.keyVersion === cipher.currentVersion) {
        result.alreadyCurrent += 1;
        continue;
      }
      try {
        const access = row.accessToken
          ? cipher.encrypt(
              cipher.decrypt(row.accessToken, row.keyVersion, PURPOSE.access),
              PURPOSE.access,
            ).value
          : null;
        const refresh = row.refreshToken
          ? cipher.encrypt(
              cipher.decrypt(row.refreshToken, row.keyVersion, PURPOSE.refresh),
              PURPOSE.refresh,
            ).value
          : null;
        await prisma.connectedAccount.update({
          where: { id: row.id },
          data: { accessToken: access, refreshToken: refresh, keyVersion: cipher.currentVersion },
        });
        result.rotated += 1;
      } catch {
        result.failed += 1;
      }
    }
    if (rows.length < batchSize) break;
  }
  return result;
}
