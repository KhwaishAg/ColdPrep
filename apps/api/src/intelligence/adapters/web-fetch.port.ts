/**
 * The web-fetch boundary (NFR-014, SRS 6.5, FR-020, FR-021).
 *
 * Company ingestion reads public pages. The constraints are not incidental:
 *
 *   - SRS 2.5 / 7: `robots.txt` is respected, and a disallowed page is reported
 *     as skipped with a reason rather than fetched anyway
 *   - SRS 2.5: LinkedIn is never fetched. The implementation refuses the host
 *     outright; LinkedIn information enters only as text the student pastes
 *   - FR-021: every result carries its URL, retrieval time and a content hash,
 *     so provenance survives into the UI
 *   - SRS 8: the returned text is untrusted. It reaches the LLM only inside
 *     `UntrustedContext`, never as instruction
 *
 * Implemented in step 3.1, with a headless browser for pages that need
 * JavaScript to render.
 */

export interface FetchRequest {
  readonly url: string;
  /** Use a headless browser when the page needs scripting to render. */
  readonly renderJavaScript?: boolean;
  readonly timeoutMs?: number;
}

export type FetchOutcome = FetchSuccess | FetchSkipped;

export interface FetchSuccess {
  readonly status: 'fetched';
  readonly url: string;
  /** Final URL after redirects, which is what provenance should record. */
  readonly finalUrl: string;
  readonly httpStatus: number;
  readonly title: string | null;
  /** Readable text with scripts, navigation and boilerplate stripped. */
  readonly text: string;
  readonly retrievedAt: Date;
  /** SHA-256 of the body, so a re-fetch can detect an unchanged page. */
  readonly contentHash: string;
}

export interface FetchSkipped {
  readonly status: 'skipped';
  readonly url: string;
  readonly reason:
    | 'ROBOTS_DISALLOWED'
    | 'HOST_NOT_PERMITTED'
    | 'NOT_HTML'
    | 'TOO_LARGE'
    | 'TIMEOUT'
    | 'HTTP_ERROR';
  /** One human sentence for the UI (UI 40). */
  readonly detail: string;
  readonly retrievedAt: Date;
}

export interface WebFetchPort {
  fetch(request: FetchRequest): Promise<FetchOutcome>;

  /**
   * Whether this host may be fetched at all, before any request is made.
   * LinkedIn and anything else on the deny list answers false here.
   */
  isHostPermitted(url: string): boolean;
}

export const WEB_FETCH_PORT = 'WEB_FETCH_PORT';
