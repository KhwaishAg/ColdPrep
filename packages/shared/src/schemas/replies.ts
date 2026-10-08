import { z } from 'zod';
import { APPLICATION_STAGES } from '../enums';
import { idSchema } from './common';

/**
 * Replies (FR-033, FR-034). The model's output is clipped and defaulted, never trusted:
 * it only counts if the words it quotes are really in the email.
 */

const clip = (max: number) => z.string().transform((s) => s.trim().slice(0, max));

/** What the model returns for one reply. */
export const replyClassificationSchema = z.object({
  classification: z.enum(['REPLIED', 'INTERVIEW', 'REJECTED', 'OTHER']),
  confidence: z.number().transform((n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)),
  rationale: clip(240),
  /** A short phrase copied from the email that the answer rests on. */
  evidence: clip(160).nullish(),
});
export type ReplyClassificationOutput = z.infer<typeof replyClassificationSchema>;

/** Which part of the inbox is being looked at (UI 22). */
export const INBOX_TABS = ['all', 'replies', 'interviews', 'followups'] as const;
export const inboxQuerySchema = z.object({
  tab: z.enum(INBOX_TABS).default('all'),
});
export type InboxQuery = z.infer<typeof inboxQuerySchema>;

/**
 * Confirming a suggestion. The stage is the student's to pick when the reading was not
 * clear; leaving it out takes the one that was suggested. `applicationId` is for a reply
 * that could belong to more than one application.
 */
export const confirmSuggestionSchema = z.object({
  stage: z.enum(APPLICATION_STAGES).optional(),
  applicationId: idSchema.optional(),
  /** Record it as a reply and change nothing about the stage. */
  recordOnly: z.boolean().optional(),
});
export type ConfirmSuggestionInput = z.infer<typeof confirmSuggestionSchema>;
