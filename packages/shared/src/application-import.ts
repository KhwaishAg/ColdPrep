import type { ApplicationChannel, ApplicationStage, OpportunityType } from './enums';

/**
 * Reading a student's own spreadsheet of applications (CSV).
 *
 * Most students arrive with a sheet they kept before ColdPrep. This reads it without asking them
 * to rename columns: the headers are matched by what they mean ("Company", "Organisation",
 * "Employer"), the stage by the words people use ("Interview scheduled", "Got an offer"), and a
 * row that cannot be read is reported with its line number and the reason instead of being
 * guessed at. It is a pure function: the API re-reads the file itself on import and never trusts
 * rows sent back by the browser.
 */

/** Small enough to import in one request without a queue; a bigger sheet is split by the student. */
/** A byte-order mark, which Excel puts at the start of a CSV. Built from its code point so the source holds no invisible character. */
const BOM_AT_START = new RegExp(`^${String.fromCharCode(0xfeff)}`);

export const MAX_IMPORT_ROWS = 300;
export const MAX_IMPORT_CHARS = 400_000;

export interface ImportRow {
  /** The line in the file, counting the header as line 1, so the student can find it. */
  line: number;
  company: string;
  role: string;
  type: OpportunityType;
  stage: ApplicationStage;
  channel: ApplicationChannel;
  location?: string;
  link?: string;
  notes?: string;
  /** What the sheet said about when, kept as the student wrote it. */
  appliedOn?: string;
  /** Plain-language reasons this row cannot be imported. Empty means it can. */
  problems: string[];
  /** Things the reader changed or guessed, which the preview shows. */
  notices: string[];
}

export interface ImportSheet {
  rows: ImportRow[];
  delimiter: ',' | ';' | '\t';
  /** Columns that were not used, so nothing the student typed is silently dropped. */
  ignoredColumns: string[];
  /** Problems with the file as a whole. */
  problems: string[];
}

const FIELD_ALIASES: Record<string, string[]> = {
  company: ['company', 'company name', 'organisation', 'organization', 'employer', 'firm', 'org'],
  role: [
    'role',
    'position',
    'job title',
    'title',
    'job',
    'role title',
    'profile',
    'designation',
    'opening',
  ],
  stage: ['stage', 'status', 'state', 'progress', 'application status', 'round'],
  type: ['type', 'job type', 'kind', 'opportunity type', 'employment type'],
  channel: ['channel', 'source', 'mode', 'route', 'how'],
  location: ['location', 'city', 'place', 'where'],
  link: ['link', 'url', 'apply link', 'posting', 'job link', 'careers page', 'website'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks', 'details'],
  appliedOn: ['applied on', 'applied', 'date', 'date applied', 'applied date', 'application date'],
};

const normaliseHeader = (h: string): string =>
  h
    .replace(BOM_AT_START, '')
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The stage words people actually write, most specific first. */
const STAGE_WORDS: [RegExp, ApplicationStage][] = [
  [/\b(accepted|joined|signed|offer accepted)\b/, 'ACCEPTED'],
  [/\b(withdrew|withdrawn|dropped|not interested|declined)\b/, 'WITHDRAWN'],
  [
    /\b(reject|rejected|not selected|not shortlisted|unsuccessful|no response|ghosted|closed)\b/,
    'REJECTED',
  ],
  [/\b(offer|offered|selected|got in|ppo|placed)\b/, 'OFFER'],
  [/\b(hr|managerial|culture|final round|fitment)\b/, 'HR_INTERVIEW'],
  [
    /\b(technical|tech|interview|coding round|onsite|on site|panel|round 2|round 3|round 1)\b/,
    'TECHNICAL_INTERVIEW',
  ],
  [
    /\b(oa|online assessment|online test|test|assessment|aptitude|hackerrank|codility|ppt|pre placement talk|coding test)\b/,
    'OA_PPT',
  ],
  [
    /\b(acknowledged|received|under review|in review|shortlisted|screening|replied|reply)\b/,
    'ACKNOWLEDGED',
  ],
  [
    /\b(contacted|emailed|mailed|reached out|messaged|cold email|referred|referral sent)\b/,
    'CONTACTED',
  ],
  [/\b(applied|submitted|application sent|sent application)\b/, 'APPLIED'],
  [/\b(saved|bookmarked|to apply|will apply|wishlist|later|planned|interested)\b/, 'SAVED'],
  [/\b(found|discovered|spotted|idea)\b/, 'DISCOVERED'],
];

export function stageFromWords(raw: string): ApplicationStage | null {
  const text = raw.toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!text) return null;
  for (const [pattern, stage] of STAGE_WORDS) if (pattern.test(text)) return stage;
  return null;
}

function typeFromWords(raw: string): OpportunityType | null {
  const t = raw.toLowerCase();
  if (!t.trim()) return null;
  if (/(intern).*(ppo|full|conversion)|ppo/.test(t)) return 'INTERNSHIP_PLUS_PPO';
  if (/intern/.test(t)) return 'INTERNSHIP';
  if (/(full|fte|permanent|graduate|campus hire|sde|new grad)/.test(t)) return 'FULL_TIME';
  if (/apprentice/.test(t)) return 'APPRENTICESHIP';
  if (/(contract|freelance|part time|temporary)/.test(t)) return 'CONTRACT';
  return null;
}

function channelFromWords(raw: string): ApplicationChannel | null {
  const t = raw.toLowerCase();
  if (!t.trim()) return null;
  // "Off campus" contains "campus", so it is asked first.
  if (/(off[ -]?campus|portal|linkedin|naukri|cold|direct|website|career)/.test(t)) {
    return 'OFF_CAMPUS';
  }
  if (/(referral|referred|reference)/.test(t)) return 'REFERRAL';
  if (/(campus|college|placement cell|tpo)/.test(t)) return 'ON_CAMPUS';
  return null;
}

/** RFC 4180 reading: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(BOM_AT_START, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

function detectDelimiter(text: string): ',' | ';' | '\t' {
  const head = text.replace(BOM_AT_START, '').split(/\r?\n/).slice(0, 5).join('\n');
  const count = (d: string) => head.split(d).length - 1;
  const [comma, semi, tab] = [count(','), count(';'), count('\t')];
  if (tab > comma && tab >= semi) return '\t';
  if (semi > comma) return ';';
  return ',';
}

const clean = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

export function readApplicationSheet(text: string): ImportSheet {
  const problems: string[] = [];
  if (!text.trim()) {
    return {
      rows: [],
      delimiter: ',',
      ignoredColumns: [],
      problems: ['That file is empty.'],
    };
  }
  if (text.length > MAX_IMPORT_CHARS) {
    return {
      rows: [],
      delimiter: ',',
      ignoredColumns: [],
      problems: [
        'That file is too large. Split it into smaller sheets and import them one by one.',
      ],
    };
  }
  const delimiter = detectDelimiter(text);
  const table = parseCsv(text, delimiter);
  const header = (table[0] ?? []).map(normaliseHeader);

  const columnFor = (field: string): number =>
    header.findIndex((h) => (FIELD_ALIASES[field] ?? []).includes(h));
  const index = Object.fromEntries(
    Object.keys(FIELD_ALIASES).map((f) => [f, columnFor(f)]),
  ) as Record<string, number>;
  const used = new Set(Object.values(index).filter((i) => i >= 0));
  const ignoredColumns = (table[0] ?? [])
    .map((h, i) => ({ h: clean(h), i }))
    .filter(({ h, i }) => h && !used.has(i))
    .map(({ h }) => h);

  if ((index.company ?? -1) < 0) problems.push('There is no company column. Name one "Company".');
  if ((index.role ?? -1) < 0)
    problems.push('There is no role column. Name one "Role" or "Position".');
  if (problems.length > 0) return { rows: [], delimiter, ignoredColumns, problems };

  const body = table.slice(1);
  if (body.length === 0) {
    return {
      rows: [],
      delimiter,
      ignoredColumns,
      problems: ['There are no rows under the header.'],
    };
  }
  if (body.length > MAX_IMPORT_ROWS) {
    problems.push(
      `That sheet has ${body.length} rows and ColdPrep imports ${MAX_IMPORT_ROWS} at a time. The first ${MAX_IMPORT_ROWS} are shown; import the rest as a second file.`,
    );
  }

  const cell = (row: string[], field: string): string =>
    index[field]! >= 0 ? clean(row[index[field]!]) : '';

  const rows: ImportRow[] = body.slice(0, MAX_IMPORT_ROWS).map((row, i) => {
    const rowProblems: string[] = [];
    const notices: string[] = [];
    const company = cell(row, 'company');
    const role = cell(row, 'role');
    if (!company) rowProblems.push('No company on this row.');
    if (!role) rowProblems.push('No role on this row.');
    if (company.length > 160) rowProblems.push('The company name is longer than 160 characters.');
    if (role.length > 200) rowProblems.push('The role is longer than 200 characters.');

    const stageText = cell(row, 'stage');
    let stage: ApplicationStage = 'APPLIED';
    if (stageText) {
      const found = stageFromWords(stageText);
      if (found) stage = found;
      else {
        stage = 'SAVED';
        notices.push(`"${stageText}" was not recognised as a stage, so it is imported as Saved.`);
      }
    } else if ((index.stage ?? -1) < 0) {
      notices.push('The sheet has no stage column, so these are imported as Applied.');
    }

    const typeText = cell(row, 'type');
    let type: OpportunityType = 'INTERNSHIP';
    const typeFound = typeFromWords(typeText) ?? typeFromWords(role);
    if (typeFound) type = typeFound;
    else if (typeText)
      notices.push(`"${typeText}" was not recognised as a type; imported as Internship.`);

    const channelText = cell(row, 'channel');
    let channel: ApplicationChannel = 'OFF_CAMPUS';
    const channelFound = channelFromWords(channelText);
    if (channelFound) channel = channelFound;

    const linkText = cell(row, 'link');
    let link: string | undefined;
    if (linkText) {
      const candidate = /^https?:\/\//i.test(linkText) ? linkText : `https://${linkText}`;
      try {
        const u = new URL(candidate);
        if (u.hostname.includes('.') && /^https?:$/.test(u.protocol)) link = u.toString();
        else notices.push('The link did not look like a web address, so it was left out.');
      } catch {
        notices.push('The link did not look like a web address, so it was left out.');
      }
    }

    return {
      line: i + 2,
      company,
      role,
      type,
      stage,
      channel,
      location: cell(row, 'location').slice(0, 120) || undefined,
      link,
      notes: cell(row, 'notes').slice(0, 1500) || undefined,
      appliedOn: cell(row, 'appliedOn').slice(0, 40) || undefined,
      problems: rowProblems,
      notices,
    };
  });

  // The same company and role twice in one file: the second is not imported.
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.problems.length > 0) continue;
    const key = `${r.company.toLowerCase()}|${r.role.toLowerCase()}`;
    if (seen.has(key)) r.problems.push('Repeats an earlier row for the same company and role.');
    seen.add(key);
  }

  return { rows, delimiter, ignoredColumns, problems };
}

/** A header the student can paste into a sheet, used by the screen's "download a template". */
export const IMPORT_TEMPLATE =
  'Company,Role,Stage,Type,Channel,Location,Link,Applied on,Notes\n' +
  'Acme Labs,Backend Intern,Applied,Internship,Off campus,Bengaluru,https://acme.example/careers,2026-09-12,Referred by a senior\n';
