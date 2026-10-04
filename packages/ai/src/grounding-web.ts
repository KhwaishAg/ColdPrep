import type { CompanyExtraction, PostingExtraction } from '@coldprep/shared';
import { normaliseForMatch } from './grounding';

// Alternation, not a character class: a joiner inside a class reads as a joined sequence.
const ZERO_WIDTH = new RegExp(
  [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code)).join('|'),
  'g',
);

/** Models tidy typography when quoting; pages are full of curly quotes and dashes. */
const norm = (text: string): string =>
  normaliseForMatch(text)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(ZERO_WIDTH, '');

/**
 * Mechanical hallucination checks for what is read from the web (SRS 11, 2.5).
 *
 * Pages, postings and pasted text are untrusted, and the model that reads them
 * can be wrong or can be talked into things. So nothing it returns is kept
 * merely because it was returned: every name, place, technology, pay figure and
 * quoted passage must appear in the text that was actually read, and an item
 * that does not is dropped and counted. What survives is traceable to the page.
 *
 * Summaries are the one thing that is the model's own words. They are kept only
 * when the passage they claim to rest on really is in the text, and the screen
 * marks them as written by AI.
 */

const found = (haystack: string, needle: string | undefined): boolean => {
  if (!needle) return false;
  const n = norm(needle);
  return n.length > 0 && haystack.includes(n);
};

export interface GroundedCompany {
  extraction: CompanyExtraction;
  droppedCount: number;
}

export function groundCompanyExtraction(
  extraction: CompanyExtraction,
  text: string,
): GroundedCompany {
  const haystack = norm(text);
  let dropped = 0;
  const keep = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    if (found(haystack, value)) return value;
    dropped += 1;
    return undefined;
  };
  const keepAll = (values: string[]): string[] => values.filter((v) => keep(v) !== undefined);

  const summaryGrounded = found(haystack, extraction.summaryQuote);
  if (extraction.summary && !summaryGrounded) dropped += 1;

  return {
    extraction: {
      name: keep(extraction.name),
      summary: summaryGrounded ? extraction.summary : '',
      summaryQuote: summaryGrounded ? extraction.summaryQuote : '',
      industry: extraction.industry,
      headquarters: keep(extraction.headquarters),
      sizeLabel: keep(extraction.sizeLabel),
      products: keepAll(extraction.products),
      technologies: keepAll(extraction.technologies),
      locations: keepAll(extraction.locations),
      // A role counts as open only if both the quote and the title are on the page.
      openRoles: extraction.openRoles.filter((role) => {
        const ok = found(haystack, role.quote) && found(haystack, role.title);
        if (!ok) dropped += 1;
        return ok;
      }),
    },
    droppedCount: dropped,
  };
}

export interface GroundedPosting {
  extraction: PostingExtraction;
  droppedCount: number;
}

export function groundPostingExtraction(
  extraction: PostingExtraction,
  text: string,
): GroundedPosting {
  const haystack = norm(text);
  let dropped = 0;
  const keep = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    if (found(haystack, value)) return value;
    dropped += 1;
    return undefined;
  };

  return {
    extraction: {
      ...extraction,
      title: keep(extraction.title),
      companyName: keep(extraction.companyName),
      location: keep(extraction.location),
      stipendText: keep(extraction.stipendText),
      ctcText: keep(extraction.ctcText),
      requirements: extraction.requirements.filter((req) => {
        const ok = found(haystack, req.rawText) && req.label.length > 0;
        if (!ok) dropped += 1;
        return ok;
      }),
    },
    droppedCount: dropped,
  };
}
