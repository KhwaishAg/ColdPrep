import { ATS_HOST_SUFFIXES, hostOf } from '@coldprep/shared';
import type { PageLink } from './types';

/**
 * Finding a company's careers and about pages from its home page's links.
 *
 * Only links on the same site are followed, plus the careers pages that
 * employers commonly host with an applicant-tracking service. Nothing is
 * followed because a page *told* a reader or a model to go there: links are
 * chosen here, by rule, from the page's real anchors.
 */

const CAREERS_PATH =
  /\/(careers?|jobs?|join(?:-us)?|work-with-us|openings|opportunities|hiring)(?:\/|$)/i;
const CAREERS_TEXT =
  /\b(careers?|jobs?|join us|work with us|we'?re hiring|open (?:roles|positions)|openings)\b/i;
const ABOUT_PATH = /\/(about(?:-us)?|company|who-we-are|our-story)(?:\/|$)/i;
const ABOUT_TEXT = /\b(about(?: us)?|our story|who we are|company)\b/i;

function sameSite(candidate: string, base: string): boolean {
  const a = hostOf(candidate);
  const b = hostOf(base);
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

function isAts(url: string): boolean {
  const host = hostOf(url);
  return host ? ATS_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`)) : false;
}

function pick(
  links: readonly PageLink[],
  base: string,
  path: RegExp,
  text: RegExp,
  allowAts: boolean,
): string | null {
  let best: { href: string; score: number } | null = null;
  for (const link of links) {
    const onSite = sameSite(link.href, base);
    if (!onSite && !(allowAts && isAts(link.href))) continue;
    let pathname: string;
    try {
      pathname = new URL(link.href).pathname;
    } catch {
      continue;
    }
    // The home page itself is not a candidate.
    if (link.href === base || pathname === '/' || pathname === '') {
      if (!isAts(link.href)) continue;
    }
    let score = 0;
    if (path.test(pathname)) score += 2;
    if (text.test(link.text)) score += 2;
    if (isAts(link.href) && allowAts) score += 1;
    // Shorter paths are index pages; deeper ones are individual postings.
    score -= Math.min(2, Math.max(0, pathname.split('/').filter(Boolean).length - 1) * 0.5);
    if (score >= 2 && (!best || score > best.score)) best = { href: link.href, score };
  }
  return best?.href ?? null;
}

export const findCareersLink = (links: readonly PageLink[], base: string): string | null =>
  pick(links, base, CAREERS_PATH, CAREERS_TEXT, true);

export const findAboutLink = (links: readonly PageLink[], base: string): string | null =>
  pick(links, base, ABOUT_PATH, ABOUT_TEXT, false);
