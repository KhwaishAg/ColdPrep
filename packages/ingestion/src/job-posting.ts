import type { OpportunityType, WorkMode } from '@coldprep/shared';
import { htmlFragmentToText } from './html';

/**
 * A posting's own structured data (schema.org JobPosting, in a page's JSON-LD).
 *
 * Many employers and job boards publish it, and it is the most trustworthy
 * thing on the page: the site stated these fields itself. So the title, place,
 * pay, dates and employer are taken from here when present, and a model only
 * reads the free text for requirements.
 */

export interface JobPostingFacts {
  title?: string;
  descriptionText?: string;
  type?: OpportunityType;
  workMode?: WorkMode;
  location?: string;
  salaryText?: string;
  datePosted?: Date;
  validThrough?: Date;
  employerName?: string;
  employerUrl?: string;
  employerLogo?: string;
  applyUrl?: string;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;

function* walk(node: unknown): Generator<Json> {
  if (Array.isArray(node)) {
    for (const item of node) yield* walk(item);
  } else if (isObject(node)) {
    yield node;
    if (node['@graph']) yield* walk(node['@graph']);
  }
}

function isJobPosting(node: Json): boolean {
  const type = node['@type'];
  return Array.isArray(type) ? type.includes('JobPosting') : type === 'JobPosting';
}

function toDate(v: unknown): Date | undefined {
  const s = str(v);
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function placeText(location: unknown): string | undefined {
  const places = Array.isArray(location) ? location : [location];
  const names: string[] = [];
  for (const place of places) {
    if (!isObject(place)) continue;
    const address = isObject(place.address) ? place.address : undefined;
    const parts = [
      str(address?.addressLocality),
      str(address?.addressRegion),
      str(address?.addressCountry) ??
        (isObject(address?.addressCountry) ? str(address.addressCountry.name) : undefined),
    ].filter(Boolean);
    const text = parts.length ? parts.join(', ') : str(place.name);
    if (text) names.push(text);
  }
  return names.length ? [...new Set(names)].slice(0, 3).join(' · ') : undefined;
}

function salaryText(base: unknown): string | undefined {
  if (!isObject(base)) return undefined;
  const currency = str(base.currency) ?? '';
  const value = isObject(base.value) ? base.value : undefined;
  if (!value) return undefined;
  const unit = str(value.unitText)?.toLowerCase();
  const min = value.minValue;
  const max = value.maxValue;
  const single = value.value;
  const range =
    min !== undefined && max !== undefined
      ? `${min}–${max}`
      : single !== undefined
        ? String(single)
        : undefined;
  if (!range) return undefined;
  return `${currency ? `${currency} ` : ''}${range}${unit ? ` per ${unit}` : ''}`.trim();
}

function mapType(employmentType: unknown): OpportunityType | undefined {
  const values = (Array.isArray(employmentType) ? employmentType : [employmentType])
    .map((v) => str(v)?.toUpperCase())
    .filter(Boolean) as string[];
  if (values.some((v) => v.includes('INTERN'))) return 'INTERNSHIP';
  if (values.some((v) => v.includes('FULL'))) return 'FULL_TIME';
  if (values.some((v) => v.includes('CONTRACT') || v.includes('TEMPORARY'))) return 'CONTRACT';
  return undefined;
}

/** The first JobPosting in the page's structured data, or null. */
export function parseJobPosting(jsonLd: readonly unknown[]): JobPostingFacts | null {
  for (const root of jsonLd) {
    for (const node of walk(root)) {
      if (!isJobPosting(node)) continue;
      const org = isObject(node.hiringOrganization) ? node.hiringOrganization : undefined;
      const remote = str(node.jobLocationType)?.toUpperCase() === 'TELECOMMUTE';
      const description = str(node.description);
      return {
        title: str(node.title),
        descriptionText: description ? htmlFragmentToText(description) : undefined,
        type: mapType(node.employmentType),
        workMode: remote ? 'REMOTE' : undefined,
        location: placeText(node.jobLocation) ?? (remote ? 'Remote' : undefined),
        salaryText: salaryText(node.baseSalary),
        datePosted: toDate(node.datePosted),
        validThrough: toDate(node.validThrough),
        employerName: str(org?.name),
        employerUrl: str(org?.sameAs) ?? str(org?.url),
        employerLogo:
          typeof org?.logo === 'string' ? org.logo : str((org?.logo as Json | undefined)?.url),
        applyUrl: str(node.url),
      };
    }
  }
  return null;
}

/** A posting that says it closed in the past is not evidence of an open role. */
export function isExpired(facts: JobPostingFacts, now: Date): boolean {
  return facts.validThrough !== undefined && facts.validThrough.getTime() < now.getTime();
}
