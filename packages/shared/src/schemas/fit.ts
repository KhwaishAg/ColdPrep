import { z } from 'zod';
import { idSchema } from './common';

/**
 * What the model may return when it helps with a fit (SRS 11). Both outputs are
 * checked afterwards against the profile and the computed result, so a model that
 * is wrong, or talked into something by a posting, changes nothing.
 */

const clip = (max: number) => z.string().transform((s) => s.trim().slice(0, max));

/** Matches for requirements the rules could not place. */
export const fitMatchingSchema = z.object({
  matches: z
    .array(
      z.object({
        requirementId: clip(60),
        /** `skill:<id>`, `project:<id>` or `experience:<id>`, exactly as given. */
        itemKey: clip(120),
        strength: z
          .string()
          .nullish()
          .transform((v) =>
            (v ?? '').toUpperCase() === 'GOOD' ? ('GOOD' as const) : ('PARTIAL' as const),
          ),
        /** A passage copied from that profile item. Checked against it. */
        quote: clip(300),
      }),
    )
    .nullish()
    .transform((v) => (v ?? []).slice(0, 40)),
});
export type FitMatching = z.infer<typeof fitMatchingSchema>;

/** One or two sentences that restate a computed result. */
export const fitSummarySchema = z.object({
  summary: clip(420),
});
export type FitSummary = z.infer<typeof fitSummarySchema>;

/** Asks for a fit to be worked out. `useAi` is on unless the student turned it off for this run. */
export const fitRequestSchema = z.object({
  useAi: z.boolean().default(true),
});
export type FitRequest = z.infer<typeof fitRequestSchema>;

export const fitOpportunityParamSchema = z.object({ id: idSchema });
