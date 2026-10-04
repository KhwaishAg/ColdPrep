import { describe, expect, it } from 'vitest';
import {
  buildSkillIndex,
  deniedHostReason,
  ingestRequestSchema,
  isAtsHost,
  matchSkill,
  normaliseSkillLabel,
  postingExtractionSchema,
  companyExtractionSchema,
} from './index';

const catalogue = [
  { id: '1', slug: 'react', name: 'React', aliases: ['react.js', 'reactjs'] },
  { id: '2', slug: 'nodejs', name: 'Node.js', aliases: ['node', 'nodejs'] },
  { id: '3', slug: 'cpp', name: 'C++', aliases: ['c++', 'cpp', 'c/c++'] },
  { id: '4', slug: 'postgresql', name: 'PostgreSQL', aliases: ['postgres', 'psql'] },
  { id: '5', slug: 'machine-learning', name: 'Machine learning', aliases: ['ml'] },
  { id: '6', slug: 'aws', name: 'AWS', aliases: ['amazon web services'] },
];
const index = buildSkillIndex(catalogue);
const idOf = (label: string) => matchSkill(label, index)?.id ?? null;

describe('skill matching (FR-022)', () => {
  it('folds the usual spellings of a skill into one catalogue row', () => {
    expect(idOf('React')).toBe('1');
    expect(idOf('ReactJS')).toBe('1');
    expect(idOf('React.js')).toBe('1');
    expect(idOf('react js')).toBe('1');
    expect(idOf('Node')).toBe('2');
    expect(idOf('Node.js')).toBe('2');
    expect(idOf('NodeJS')).toBe('2');
    expect(idOf('C++')).toBe('3');
    expect(idOf('Postgres')).toBe('4');
    expect(idOf('ML')).toBe('5');
    expect(idOf('Amazon Web Services')).toBe('6');
  });

  it('ignores decoration around the name', () => {
    expect(idOf('Proficiency in React.js (hooks)')).toBe('1');
    expect(idOf('Experience with PostgreSQL')).toBe('4');
    expect(idOf('Node.js framework')).toBe('2');
    expect(normaliseSkillLabel('Strong knowledge of Python programming')).toBe('python');
  });

  it('leaves an unknown skill unmapped instead of guessing', () => {
    expect(idOf('FastAPI')).toBeNull();
    expect(idOf('Reactive programming')).toBeNull();
    expect(idOf('')).toBeNull();
  });
});

describe('where ingestion may read (SRS 2.5)', () => {
  it('refuses LinkedIn on every form of the host', () => {
    for (const url of [
      'https://www.linkedin.com/jobs/view/123',
      'https://in.linkedin.com/company/acme',
      'http://LINKEDIN.com/x',
      'https://lnkd.in/abc',
    ]) {
      expect(deniedHostReason(url)).toMatch(/does not read LinkedIn/);
    }
  });

  it('does not refuse a host that merely contains the name', () => {
    expect(deniedHostReason('https://notlinkedin.com/')).toBeNull();
    expect(deniedHostReason('https://linkedin.example.org/')).toBeNull();
    expect(deniedHostReason('https://acme.com/careers')).toBeNull();
  });

  it('knows which hosts are job boards rather than employers', () => {
    expect(isAtsHost('https://boards.greenhouse.io/acme/jobs/1')).toBe(true);
    expect(isAtsHost('https://jobs.lever.co/acme')).toBe(true);
    expect(isAtsHost('https://acme.com/careers')).toBe(false);
    expect(isAtsHost('https://greenhouse.io.evil.test/')).toBe(false);
  });
});

describe('ingest request', () => {
  it('needs a link for a link, and refuses LinkedIn in it', () => {
    expect(ingestRequestSchema.safeParse({ mode: 'COMPANY_URL' }).success).toBe(false);
    const denied = ingestRequestSchema.safeParse({
      mode: 'JOB_URL',
      url: 'https://www.linkedin.com/jobs/view/1',
    });
    expect(denied.success).toBe(false);
    expect(
      ingestRequestSchema.safeParse({ mode: 'JOB_URL', url: 'https://acme.com/j/1' }).success,
    ).toBe(true);
  });

  it('needs enough pasted text and a company to attach it to', () => {
    const base = { mode: 'PASTED_POSTING' as const };
    expect(
      ingestRequestSchema.safeParse({ ...base, text: 'short', companyName: 'Acme' }).success,
    ).toBe(false);
    expect(ingestRequestSchema.safeParse({ ...base, text: 'x'.repeat(100) }).success).toBe(false);
    expect(
      ingestRequestSchema.safeParse({ ...base, text: 'x'.repeat(100), companyName: 'Acme' })
        .success,
    ).toBe(true);
  });

  it('refuses a link that is not http or https', () => {
    expect(
      ingestRequestSchema.safeParse({ mode: 'COMPANY_URL', url: 'file:///etc/passwd' }).success,
    ).toBe(false);
    expect(
      ingestRequestSchema.safeParse({ mode: 'COMPANY_URL', url: 'javascript:alert(1)' }).success,
    ).toBe(false);
  });
});

describe('model output is shortened and defaulted, never trusted', () => {
  it('clips long text and treats nulls as absent', () => {
    const parsed = companyExtractionSchema.parse({
      summary: 'x'.repeat(2000),
      summaryQuote: 'quote',
      industry: null,
      products: null,
    });
    expect(parsed.summary).toHaveLength(700);
    expect(parsed.industry).toBeUndefined();
    expect(parsed.products).toEqual([]);
  });

  it('turns an unknown requirement kind into OTHER and drops an out-of-range year count', () => {
    const parsed = postingExtractionSchema.parse({
      summary: 's',
      type: 'volunteer',
      requirements: [
        { rawText: 'Python', label: 'Python', kind: 'wizardry', isMandatory: null, minYears: 99 },
      ],
    });
    expect(parsed.type).toBeUndefined();
    expect(parsed.requirements[0]).toMatchObject({
      kind: 'OTHER',
      isMandatory: false,
      minYears: undefined,
    });
  });
});
