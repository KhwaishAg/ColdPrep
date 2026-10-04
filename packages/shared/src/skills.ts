/**
 * Skill names, normalised (FR-022).
 *
 * A job posting says "ReactJS", a resume says "React.js", the catalogue says
 * `react`. Matching them is a lookup against the catalogue's names and aliases,
 * not guesswork: a label either folds into a catalogue skill by an explicit key
 * or it stays unmapped, and an unmapped label is shown as written rather than
 * forced into the nearest skill.
 */

export function skillSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.js\b/g, 'js')
    .replace(/[^a-z0-9+#]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const LEADING_PHRASES =
  /^(?:strong|solid|good|excellent|deep|working|hands-on|basic|proven|prior|practical)?\s*(?:experience|proficiency|knowledge|understanding|familiarity|expertise|skills?|background)\s+(?:with|in|of|using)\s+/i;
/** "Strong Python skills" is Python. Only a leading adjective is dropped, never the skill itself. */
const ADJECTIVES =
  /^(?:strong|solid|good|excellent|deep|working|hands-on|basic|proven|prior|practical|advanced|extensive)\s+(?=\S)/;
const TRAILING_WORDS =
  /\s+(?:framework|library|libraries|programming(?: language)?|language|skills?|development|technologies|technology|fundamentals)$/i;

/** The label with decoration removed, lower-cased: "Proficiency in React.js (hooks)" becomes "react.js". */
export function normaliseSkillLabel(label: string): string {
  let out = label
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  out = out.replace(LEADING_PHRASES, '');
  out = out.replace(ADJECTIVES, '');
  out = out.replace(TRAILING_WORDS, '');
  return out.replace(/^[\s,.;:/-]+|[\s,.;:/-]+$/g, '').trim();
}

export interface CatalogueSkill {
  id: string;
  slug: string;
  name: string;
  aliases: readonly string[];
}

/** Every way a skill might be written, collapsed to comparable keys. */
function keysFor(text: string): string[] {
  const lower = text.toLowerCase().trim();
  const normalised = normaliseSkillLabel(text);
  const squash = (s: string) => s.replace(/[.\s_-]+/g, '');
  return [
    ...new Set([
      lower,
      normalised,
      skillSlug(normalised),
      squash(lower),
      squash(normalised),
      squash(normalised.replace(/\.?js$/, '')),
    ]),
  ].filter(Boolean);
}

export type SkillIndex = Map<string, CatalogueSkill>;

/** Built once per run; the catalogue is a few hundred rows at most. */
export function buildSkillIndex(catalogue: readonly CatalogueSkill[]): SkillIndex {
  const index: SkillIndex = new Map();
  // Slug and name first, so an alias never shadows a skill's own name.
  for (const skill of catalogue) {
    for (const key of [...keysFor(skill.slug), ...keysFor(skill.name)]) {
      if (!index.has(key)) index.set(key, skill);
    }
  }
  for (const skill of catalogue) {
    for (const alias of skill.aliases) {
      for (const key of keysFor(alias)) if (!index.has(key)) index.set(key, skill);
    }
  }
  return index;
}

/** The catalogue skill this label means, or null when none does. */
export function matchSkill(label: string, index: SkillIndex): CatalogueSkill | null {
  for (const key of keysFor(label)) {
    const hit = index.get(key);
    if (hit) return hit;
  }
  return null;
}
