import { PrismaClient, createPgAdapter } from '@coldprep/db';
import { cipherFromEnv, rotateTokenEncryption } from '@coldprep/integrations';
import { workerEnv } from '../config';

/**
 * Re-encrypts every connected account's tokens with the current encryption key (SRS 8.2).
 *
 * Run after replacing the key (see `cipherFromEnv` for the steps):
 *
 *   pnpm --filter @coldprep/worker rotate-keys
 *
 * It can be run again at any time and stops safely: each account is rewritten on its own. It
 * prints counts and never a key or a token.
 */
async function main(): Promise<void> {
  const env = workerEnv();
  const cipher = cipherFromEnv(env);
  const prisma = new PrismaClient({ adapter: createPgAdapter(env.DATABASE_URL, 2) });
  try {
    const result = await rotateTokenEncryption(prisma, cipher);
    process.stdout.write(
      `Encryption key version ${cipher.currentVersion}: ${result.rotated} rotated, ` +
        `${result.alreadyCurrent} already current, ${result.failed} could not be read.\n`,
    );
    if (result.failed > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
