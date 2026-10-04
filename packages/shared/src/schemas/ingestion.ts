import { z } from 'zod';
import { OPPORTUNITY_TYPES, WORK_MODES } from '../enums';
import { deniedHostReason } from '../ingestion';
import { httpUrlSchema, idSchema } from './common';

/** What the student asked ColdPrep to read (FR-020). */
export const INGEST_MODES = ['COMPANY_URL', 'JOB_URL', 'PASTED_COMPANY', 'PASTED_POSTING'] as const;
export type IngestMode = (typeof INGEST_MODES)[number];

export const PASTED_TEXT_MIN = 80;

export const ingestRequestSchema = z
  .object({
    mode: z.enum(INGEST_MODES),
    url: httpUrlSchema.optional(),
    text: z.string().trim().max(60_000).optional(),
    /** Needed for pasted text, where there is no page to name the employer. */
    companyName: z
      .string()
      .trim()
      .max(160)
      .optional()
      .transform((v) => (v === '' ? undefined : v)),
    /** Reads into a company the student already tracks (a refresh, or a pasted posting for it). */
    companyId: idSchema.optional(),
    opportunityType: z.enum(OPPORTUNITY_TYPES).optional(),
  })
  .superRefine((value, ctx) => {
    const isUrl = value.mode === 'COMPANY_URL' || value.mode === 'JOB_URL';
    if (isUrl) {
      if (!value.url) {
        ctx.addIssue({ code: 'custom', path: ['url'], message: 'Paste the link to read.' });
      } else {
        const denied = deniedHostReason(value.url);
        if (denied) ctx.addIssue({ code: 'custom', path: ['url'], message: denied });
      }
      return;
    }
    if (!value.text || value.text.length < PASTED_TEXT_MIN) {
      ctx.addIssue({
        code: 'custom',
        path: ['text'],
        message: `Paste a little more, at least ${PASTED_TEXT_MIN} characters, so there is something to read.`,
      });
    }
    if (!value.companyName && !value.companyId) {
      ctx.addIssue({
        code: 'custom',
        path: ['companyName'],
        message: 'Which company is this about?',
      });
    }
  });
/** What a caller supplies. The transforms only tidy, so input and output differ in nothing a caller sets. */
export type IngestRequest = z.input<typeof ingestRequestSchema>;

// ---------------------------------------------------------------------------
// What the model returns (SRS 11). Everything is clipped rather than rejected
// when too long, so a verbose answer is shortened and a missing field is simply
// absent. Quotes are kept whole, because they are checked against the page.
// ---------------------------------------------------------------------------

const clip = (max: number) => z.string().transform((s) => s.trim().slice(0, max));
const optClip = (max: number) =>
  z
    .string()
    .nullish()
    .transform((s) => {
      const out = (s ?? '').trim().slice(0, max);
      return out === '' ? undefined : out;
    });
const list = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(item)
    .nullish()
    .transform((v) => (v ?? []).slice(0, max));

export const companyExtractionSchema = z.object({
  name: optClip(160),
  /** One to three sentences, in the model's words. Shown marked as AI-written. */
  summary: clip(700),
  /** A passage copied from the page that the summary rests on. */
  summaryQuote: clip(400),
  industry: optClip(120),
  headquarters: optClip(120),
  sizeLabel: optClip(60),
  products: list(clip(100), 12),
  technologies: list(clip(60), 20),
  locations: list(clip(80), 10),
  openRoles: list(z.object({ title: clip(160), quote: clip(300) }), 15),
});
export type CompanyExtraction = z.infer<typeof companyExtractionSchema>;

export const REQUIREMENT_KINDS = [
  'SKILL',
  'QUALIFICATION',
  'EXPERIENCE',
  'RESPONSIBILITY',
  'ELIGIBILITY',
  'OTHER',
] as const;
export type RequirementKindValue = (typeof REQUIREMENT_KINDS)[number];

const kindOrOther = z
  .string()
  .nullish()
  .transform((v) => {
    const upper = (v ?? '').toUpperCase();
    return (REQUIREMENT_KINDS as readonly string[]).includes(upper)
      ? (upper as RequirementKindValue)
      : ('OTHER' as RequirementKindValue);
  });

const enumOrUndefined = <T extends readonly string[]>(values: T) =>
  z
    .string()
    .nullish()
    .transform((v) => {
      const upper = (v ?? '').toUpperCase();
      return values.includes(upper) ? (upper as T[number]) : undefined;
    });

export const postingExtractionSchema = z.object({
  title: optClip(200),
  companyName: optClip(160),
  type: enumOrUndefined(OPPORTUNITY_TYPES),
  workMode: enumOrUndefined(WORK_MODES),
  location: optClip(120),
  stipendText: optClip(120),
  ctcText: optClip(120),
  /** What the role does, in one to three sentences. */
  summary: clip(700),
  requirements: list(
    z.object({
      /** Copied from the posting. Checked against it; dropped if absent. */
      rawText: clip(300),
      /** A short normalised name: "React", "2+ years of Java", "B.Tech in CS". */
      label: clip(80),
      kind: kindOrOther,
      isMandatory: z
        .boolean()
        .nullish()
        .transform((v) => v ?? false),
      minYears: z
        .number()
        .nullish()
        .transform((v) => (v !== null && v !== undefined && v >= 0 && v <= 30 ? v : undefined)),
    }),
    40,
  ),
});
export type PostingExtraction = z.infer<typeof postingExtractionSchema>;
