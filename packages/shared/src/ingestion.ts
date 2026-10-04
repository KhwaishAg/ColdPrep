/**
 * Rules about *where* ingestion may read, shared so the screen can refuse a
 * link before it is sent and the API can refuse it again (SRS 2.5, 7).
 */

/** Hosts ColdPrep never fetches. LinkedIn information enters only as pasted text. */
const DENIED_HOSTS = [
  { suffix: 'linkedin.com', name: 'LinkedIn' },
  { suffix: 'lnkd.in', name: 'LinkedIn' },
] as const;

/**
 * Job boards and applicant-tracking hosts: a posting here does not tell us the
 * employer's own domain, so it is never recorded as the company's domain.
 */
export const ATS_HOST_SUFFIXES = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'smartrecruiters.com',
  'myworkdayjobs.com',
  'bamboohr.com',
  'breezy.hr',
  'recruitee.com',
  'jobvite.com',
  'icims.com',
  'teamtailor.com',
  'wellfound.com',
  'angel.co',
  'naukri.com',
  'indeed.com',
  'glassdoor.com',
  'internshala.com',
  'unstop.com',
] as const;

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`);
}

/** The sentence to show when a link is refused, or null when it may be read. */
export function deniedHostReason(url: string): string | null {
  const host = hostOf(url);
  if (!host) return null;
  const hit = DENIED_HOSTS.find((d) => hostMatches(host, d.suffix));
  return hit
    ? `ColdPrep does not read ${hit.name} pages. Paste the text you can see there instead.`
    : null;
}

export function isAtsHost(url: string): boolean {
  const host = hostOf(url);
  return host ? ATS_HOST_SUFFIXES.some((s) => hostMatches(host, s)) : false;
}

/** Pasted or fetched text is cut to this before it reaches a model (NFR-009). */
export const INGEST_TEXT_LIMIT = 30_000;
