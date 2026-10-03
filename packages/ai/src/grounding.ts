import type { ResumeExtraction } from '@coldprep/shared';

/**
 * Mechanical hallucination check for resume extraction (SRS §11).
 *
 * The prompt asks the model to quote the resume for every item. Asking is not
 * enough — a model can fabricate a plausible quote — so each quote is checked
 * against the resume text itself, and an item whose quote does not appear is
 * discarded. What survives is, by construction, grounded in the document.
 *
 * Comparison ignores case and collapses whitespace, because PDF text
 * extraction routinely reflows lines and models tidy them when quoting.
 */
export function normaliseForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s ]+/g, ' ')
    .trim();
}

export interface GroundingReport {
  extraction: ResumeExtraction;
  /** How many items were dropped for citing text the resume does not contain. */
  droppedCount: number;
}

export function groundExtraction(
  extraction: ResumeExtraction,
  resumeText: string,
): GroundingReport {
  const haystack = normaliseForMatch(resumeText);
  let dropped = 0;

  const keep = <T extends { sourceQuote: string }>(items: T[]): T[] =>
    items.filter((item) => {
      const found = haystack.includes(normaliseForMatch(item.sourceQuote));
      if (!found) dropped += 1;
      return found;
    });

  const grounded: ResumeExtraction = {
    skills: keep(extraction.skills),
    projects: keep(extraction.projects),
    experiences: keep(extraction.experiences),
    education: keep(extraction.education),
  };

  return { extraction: grounded, droppedCount: dropped };
}
