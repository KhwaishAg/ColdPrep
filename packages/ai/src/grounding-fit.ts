import type { AiFitMatch, FitMatching, FitSummary } from '@coldprep/shared';
import { normaliseForMatch } from './grounding';

/**
 * Checks on what a model says about fit (SRS 11).
 *
 * The score belongs to the rules, not the model. A model may point at a profile
 * item that covers a requirement the rules could not place, and may restate the
 * result in a sentence. Both are verified before anything is used: a match must
 * name a real requirement and a real profile item and quote that item's own
 * text, and a sentence may not introduce a figure the result does not contain.
 */

export interface FitItem {
  key: string;
  type: 'SKILL' | 'PROJECT' | 'EXPERIENCE';
  id: string;
  name: string;
  /** Everything the model was shown about the item. */
  text: string;
}

export interface GroundedMatches {
  matches: AiFitMatch[];
  droppedCount: number;
}

export function groundFitMatches(
  output: FitMatching,
  requirementIds: ReadonlySet<string>,
  items: readonly FitItem[],
): GroundedMatches {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const taken = new Set<string>();
  const matches: AiFitMatch[] = [];
  let dropped = 0;
  for (const m of output.matches) {
    const item = byKey.get(m.itemKey);
    const quote = normaliseForMatch(m.quote);
    const ok =
      requirementIds.has(m.requirementId) &&
      item !== undefined &&
      quote.length >= 3 &&
      normaliseForMatch(item.text).includes(quote) &&
      !taken.has(m.requirementId);
    if (!ok || !item) {
      dropped += 1;
      continue;
    }
    taken.add(m.requirementId);
    matches.push({
      requirementId: m.requirementId,
      itemType: item.type,
      itemId: item.id,
      itemName: item.name,
      strength: m.strength,
      quote: m.quote,
    });
  }
  return { matches, droppedCount: dropped };
}

/**
 * A summary may restate the score and counts it was given, nothing else numeric.
 * Returns null when it fails, and the caller falls back to the plain sentence.
 */
export function groundFitSummary(output: FitSummary, allowed: readonly number[]): string | null {
  const text = output.summary.trim();
  if (text.length < 10) return null;
  const ok = new Set(allowed.map(String));
  for (const found of text.match(/\d+(?:\.\d+)?/g) ?? []) {
    if (!ok.has(found)) return null;
  }
  return text;
}
