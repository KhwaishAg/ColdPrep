import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import { createHash } from 'node:crypto';
import type { PageLink, PageMeta } from './types';

/**
 * HTML to readable text, with the page's own metadata (FR-020).
 *
 * The text is for a model and for the student to check, so it keeps structure
 * (headings, list items, line breaks) and drops everything a person would not
 * read: scripts, styles, navigation, forms, and anything hidden. Hidden text is
 * dropped on purpose; it is where instructions aimed at a model are usually
 * placed (SRS 8, 11).
 */

const DROP = 'script,style,noscript,svg,iframe,template,canvas,nav,footer,aside,form,select,button';
const BLOCK = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'header',
  'ul',
  'ol',
  'li',
  'table',
  'tr',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

function isHidden($el: cheerio.Cheerio<AnyNode>): boolean {
  const style = ($el.attr('style') ?? '').replace(/\s+/g, '').toLowerCase();
  return (
    $el.attr('hidden') !== undefined ||
    $el.attr('aria-hidden') === 'true' ||
    style.includes('display:none') ||
    style.includes('visibility:hidden') ||
    style.includes('font-size:0')
  );
}

function absolute(href: string | undefined, base: string): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

export interface ExtractedPage {
  title: string | null;
  text: string;
  meta: PageMeta;
}

export function extractPage(html: string, baseUrl: string): ExtractedPage {
  const $ = cheerio.load(html);

  const jsonLd: unknown[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      jsonLd.push(JSON.parse($(el).text()));
    } catch {
      // A malformed block is the site's problem, not ours.
    }
  });

  const metaContent = (selector: string): string | null => {
    const value = $(selector).first().attr('content');
    return value ? clean(value) : null;
  };

  const title =
    metaContent('meta[property="og:title"]') ?? (clean($('title').first().text()) || null);
  const description =
    metaContent('meta[name="description"]') ?? metaContent('meta[property="og:description"]');
  const siteName = metaContent('meta[property="og:site_name"]');
  const canonicalUrl = absolute($('link[rel="canonical"]').first().attr('href'), baseUrl);
  const logoUrl =
    absolute($('link[rel="apple-touch-icon"]').first().attr('href'), baseUrl) ??
    absolute($('link[rel~="icon"]').first().attr('href'), baseUrl);

  const links: PageLink[] = [];
  const seen = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = absolute($(el).attr('href'), baseUrl);
    if (!href || seen.has(href) || links.length >= 300) return;
    seen.add(href);
    links.push({ href, text: clean($(el).text()).slice(0, 100) });
  });

  // Remove what a person would not read, then read from the main content if
  // there is a substantial one, or the whole body if not.
  $(DROP).remove();
  $('[hidden],[aria-hidden="true"]').remove();
  $('*').each((_, el) => {
    if (isHidden($(el))) $(el).remove();
  });

  const mainCandidates = ['main', '[role="main"]', 'article'];
  let root: cheerio.Cheerio<AnyNode> = $('body').length ? $('body') : $.root();
  for (const selector of mainCandidates) {
    const candidate = $(selector).first();
    if (candidate.length && clean(candidate.text()).length >= 300) {
      root = candidate;
      break;
    }
  }

  const out: string[] = [];
  const walk = (node: AnyNode): void => {
    if (node.type === 'text') {
      out.push(node.data);
      return;
    }
    if (node.type !== 'tag') return;
    const name = node.name.toLowerCase();
    const block = BLOCK.has(name);
    if (block) out.push('\n');
    if (/^h[1-6]$/.test(name)) out.push('# ');
    if (name === 'li') out.push('- ');
    for (const child of node.children) walk(child);
    if (block) out.push('\n');
  };
  // A page's headline often sits in a hero or header outside <main>; keep it.
  const headline = $('h1').first();
  if (headline.length && !root.is('body') && root.find(headline).length === 0) {
    const h1 = clean(headline.text());
    if (h1) out.push(`\n# ${h1}\n`);
  }
  root.each((_, el) => walk(el));

  const text = out
    .join('')
    .replace(/[^\S\n]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    title,
    text,
    meta: { description, siteName, logoUrl, canonicalUrl, links, jsonLd },
  };
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Text of an HTML fragment, as JSON-LD descriptions are (they are HTML in a string). */
export function htmlFragmentToText(fragment: string): string {
  const $ = cheerio.load(`<div>${fragment}</div>`);
  const out: string[] = [];
  const walk = (node: AnyNode): void => {
    if (node.type === 'text') {
      out.push(node.data);
      return;
    }
    if (node.type !== 'tag') return;
    const name = node.name.toLowerCase();
    const block = BLOCK.has(name);
    if (block) out.push('\n');
    if (name === 'li') out.push('- ');
    for (const child of node.children) walk(child);
    if (block) out.push('\n');
  };
  $('div').each((_, el) => walk(el));
  return out
    .join('')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
