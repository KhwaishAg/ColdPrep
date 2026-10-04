/**
 * The web-fetch boundary (NFR-014, SRS 6.5, FR-020, FR-021).
 *
 * Company ingestion reads public pages. The constraints are not incidental:
 *
 *   - `robots.txt` is respected, and a disallowed page is reported as skipped
 *     with a reason rather than fetched anyway
 *   - LinkedIn is never fetched; its information enters only as pasted text
 *   - every result carries its URL, retrieval time and a content hash, so
 *     provenance survives into the UI (FR-021)
 *   - the returned text is untrusted (SRS 8): it reaches a model only inside
 *     `UntrustedContext`, never as instruction
 */

export interface FetchRequest {
  readonly url: string;
  /** Use a headless browser when the page needs scripting to render. */
  readonly renderJavaScript?: boolean;
}

export interface PageLink {
  readonly href: string;
  readonly text: string;
}

export interface PageMeta {
  readonly description: string | null;
  readonly siteName: string | null;
  readonly logoUrl: string | null;
  readonly canonicalUrl: string | null;
  readonly links: readonly PageLink[];
  /** Parsed `application/ld+json` blocks, untouched. */
  readonly jsonLd: readonly unknown[];
}

export interface FetchedPage {
  readonly status: 'fetched';
  readonly url: string;
  /** Final URL after redirects, which is what provenance records. */
  readonly finalUrl: string;
  readonly httpStatus: number;
  readonly title: string | null;
  /** Readable text with scripts, navigation and hidden content removed. */
  readonly text: string;
  readonly retrievedAt: Date;
  /** SHA-256 of the readable text, so a re-read can tell a page is unchanged. */
  readonly contentHash: string;
  readonly meta: PageMeta;
  /** True when a headless browser produced this rather than a plain request. */
  readonly rendered: boolean;
}

export type SkipReason =
  | 'ROBOTS_DISALLOWED'
  | 'HOST_NOT_PERMITTED'
  | 'NOT_HTML'
  | 'TOO_LARGE'
  | 'TIMEOUT'
  | 'HTTP_ERROR'
  | 'UNREACHABLE'
  | 'BROWSER_UNAVAILABLE';

export interface SkippedPage {
  readonly status: 'skipped';
  readonly url: string;
  readonly reason: SkipReason;
  /** One human sentence for the UI (UI 40). */
  readonly detail: string;
  readonly retrievedAt: Date;
}

export type FetchOutcome = FetchedPage | SkippedPage;

export interface WebFetchPort {
  fetch(request: FetchRequest): Promise<FetchOutcome>;
}

/** Renders a page in a headless browser. Optional: plain fetching works without it. */
export interface BrowserRenderer {
  render(url: string): Promise<{ html: string; finalUrl: string } | null>;
  close(): Promise<void>;
}
