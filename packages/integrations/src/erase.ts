import type { PrismaClient } from '@coldprep/db';

export interface ErasePorts {
  /** Withdraws ColdPrep's access at every provider the student connected. Best effort. */
  revokeAll(userId: string): Promise<{ revoked: number; notRevoked: number }>;
  /** Removes every stored file under a prefix; returns how many went. Null when storage is not set up. */
  deletePrefix: ((prefix: string) => Promise<number>) | null;
}

export interface EraseResult {
  /** False when the account was already gone. */
  erased: boolean;
  files: number;
  revoked: number;
  notRevoked: number;
}

/** The areas of object storage that hold a student's files, each under `<area>/<userId>/`. */
export const STORAGE_AREAS = ['resumes', 'attachments', 'exports'] as const;

/**
 * Deletes an account and everything under it (SRS 8.2, NFR-008).
 *
 * In an order that fails safe: access is withdrawn at the providers first, the stored files go
 * next, and the account row last, so a failure part-way leaves an account that can be deleted
 * again, and never one removed from the database while its files and its provider access remain.
 * Every table that holds the student's data points at the account with a cascading delete (a
 * test checks the database says so), so removing the row removes the rest. Safe to run twice.
 */
export async function eraseAccount(
  prisma: Pick<PrismaClient, 'user'>,
  userId: string,
  ports: ErasePorts,
  onStep: (percent: number, message: string) => Promise<void> = () => Promise.resolve(),
): Promise<EraseResult> {
  const exists = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!exists) return { erased: false, files: 0, revoked: 0, notRevoked: 0 };

  await onStep(15, 'Withdrawing access to your connected accounts...');
  const access = await ports.revokeAll(userId);

  await onStep(45, 'Removing your files...');
  let files = 0;
  if (ports.deletePrefix) {
    for (const area of STORAGE_AREAS) {
      files += await ports.deletePrefix(`${area}/${userId}/`);
    }
  }

  await onStep(80, 'Removing your records...');
  await prisma.user.delete({ where: { id: userId } });
  return { erased: true, files, revoked: access.revoked, notRevoked: access.notRevoked };
}
