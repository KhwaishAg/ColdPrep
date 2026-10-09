import { z } from 'zod';

/**
 * Data export and account deletion (SRS 8.2, NFR-008, UI 30).
 *
 * The rules are here so the screen, the API and the worker agree on them: what a download
 * leaves out, how long it lasts, and the words that have to be typed before an account goes.
 */

/** A download link lasts a day, then the file is removed. */
export const EXPORT_TTL_HOURS = 24;

/** What has to be typed to delete an account, so it is never a stray click. */
export const DELETE_CONFIRMATION = 'delete my account';

/**
 * Tables that hold the student's credentials or ColdPrep's own bookkeeping, and never go in a
 * download: password hashes, session tokens, two-factor secrets, and job and key records.
 */
export const EXPORT_EXCLUDED_MODELS: readonly string[] = [
  'Account',
  'Session',
  'TwoFactor',
  'Verification',
  'JobRecord',
  'IdempotencyRecord',
  'DataExport',
  'AuthFailure',
];

/** Columns left out of tables that are otherwise included. */
export const EXPORT_EXCLUDED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  // The connection and its status are the student's; the tokens are not something to hand out.
  ConnectedAccount: ['accessToken', 'refreshToken', 'keyVersion'],
  User: ['emailVerified'],
};

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Enter your password.').max(128),
  confirmation: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v === DELETE_CONFIRMATION, `Type “${DELETE_CONFIRMATION}” to confirm.`),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** What an export file is made of, shown to the student before they ask for one. */
export interface ExportSummary {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  createdAt: string;
  expiresAt: string | null;
  sizeBytes: number | null;
  /** Rows per kind of record, so the student can see what is in it. */
  counts: Record<string, number> | null;
  /** Whether a link can still be used. */
  downloadable: boolean;
}
