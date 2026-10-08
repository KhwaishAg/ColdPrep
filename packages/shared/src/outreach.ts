/**
 * Cold-email drafting, the parts that keep it honest (FR-024, FR-025, SRS 11, NFR-016).
 *
 * A draft may only say what the student's approved profile and the retrieved
 * company context say. This file is where that is made checkable instead of
 * hoped for:
 *
 *   - `buildDraftContext` turns what is known into a closed list of facts, each
 *     with a key. That list is all a model is shown, and all a check allows.
 *   - `checkDraft` reads a draft and reports anything outside it: a number that
 *     is not in the profile, a name or technology that is not in the facts, a
 *     claim of knowing the contact, a claim that the company is hiring that no
 *     page supported, a link that is not the student's own.
 *   - `personalization` measures how much of the available context a draft
 *     actually used. It counts what is in the text; it is not a model's opinion.
 *   - `templateDraft` writes a plain email from the same facts, with no model,
 *     so a draft is always possible and always passes its own checks.
 *
 * Everything is pure, so it is tested without a database or a model.
 */

export const DRAFT_ENGINE_VERSION = 'draft-checks@1';

// ---- inputs -----------------------------------------------------------------

export interface DraftSource {
  student: {
    name: string;
    headline: string | null;
    summary: string | null;
    college: string | null;
    degree: string | null;
    branch: string | null;
    graduationYear: number | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    portfolioUrl: string | null;
  };
  projects: readonly {
    id: string;
    name: string;
    description: string | null;
    stack: readonly string[];
    metrics: readonly string[];
    isHighlighted: boolean;
  }[];
  experiences: readonly {
    id: string;
    organization: string;
    role: string;
    description: string | null;
  }[];
  skills: readonly { skillId: string; name: string; proficiency: string; backed: boolean }[];
  company: {
    name: string;
    domain: string | null;
    websiteUrl: string | null;
    about: string | null;
    products: readonly string[];
    technologies: readonly string[];
    locations: readonly string[];
    /** True only when pages read recently listed open roles (SRS 2.5). */
    hiringSignal: boolean;
  };
  role: {
    title: string;
    type: string;
    location: string | null;
    /** True when the role came from a posting, so referring to the posting is honest. */
    fromPosting: boolean;
    requirements: readonly { label: string; isMandatory: boolean }[];
  } | null;
  contact: { name: string; role: string | null; email: string | null } | null;
  /** Profile items the fit check found relevant, as `project:<id>`, `skill:<id>`, `experience:<id>`. */
  relevantKeys: readonly string[];
  /**
   * What the student asked the draft to focus on, in their own words. It is theirs, so
   * anything it states (a date, a figure, a name) is a fact they stand behind and may appear
   * in the draft. It cannot establish that anyone knows the recipient or that a company is
   * hiring: those checks do not read it.
   */
  guidance?: string | null;
}

export type DraftFactGroup = 'STUDENT' | 'EXPERIENCE' | 'COMPANY' | 'ROLE' | 'CONTACT';

export interface DraftFact {
  key: string;
  group: DraftFactGroup;
  /** Short name shown in the personalization panel. */
  label: string;
  /** What a model is told, and what a check allows. */
  text: string;
  /** Words that show the fact was used when they appear in a draft. */
  markers: readonly string[];
  /** Whether the panel counts it as something a draft can draw on. */
  signal: boolean;
  /** Results the student wrote, kept whole so a draft can quote one exactly. */
  metrics?: readonly string[];
}

export interface DraftContext {
  facts: readonly DraftFact[];
  student: DraftSource['student'];
  company: DraftSource['company'];
  role: DraftSource['role'];
  contact: DraftSource['contact'];
  /** Links a draft may contain: the student's own, the contact's address, the company's site. */
  allowedLinks: readonly string[];
}

const MAX_PROJECTS = 3;
const MAX_EXPERIENCES = 2;
const MAX_SKILLS = 4;
const MAX_COMPANY_ITEMS = 3;

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];
const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

export function buildDraftContext(source: DraftSource): DraftContext {
  const facts: DraftFact[] = [];
  const s = source.student;

  facts.push({
    key: 'student.name',
    group: 'STUDENT',
    label: 'Your name',
    text: s.name,
    markers: [s.name],
    signal: false,
  });
  if (clean(s.headline)) {
    facts.push({
      key: 'student.headline',
      group: 'STUDENT',
      label: 'Your headline',
      text: clean(s.headline),
      markers: [],
      signal: false,
    });
  }
  const education = [
    [s.degree, s.branch].filter(Boolean).join(' '),
    s.college,
    s.graduationYear ? `class of ${s.graduationYear}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  if (education) {
    facts.push({
      key: 'student.education',
      group: 'STUDENT',
      label: 'Your education',
      text: education,
      markers: [],
      signal: false,
    });
  }

  const own = [s.portfolioUrl, s.githubUrl, s.linkedinUrl].filter((x): x is string => Boolean(x));
  if (own.length > 0) {
    facts.push({
      key: 'student.links',
      group: 'STUDENT',
      label: 'Your links',
      text: `Student's own links: ${own.join(', ')}`,
      markers: [],
      signal: false,
    });
  }

  // Relevant first: what the fit check found, then what the student highlighted, then the rest.
  const rel = new Set(source.relevantKeys);
  const rank = (key: string, highlighted = false): number =>
    rel.has(key) ? 0 : highlighted ? 1 : 2;

  for (const p of [...source.projects]
    .sort(
      (a, b) => rank(`project:${a.id}`, a.isHighlighted) - rank(`project:${b.id}`, b.isHighlighted),
    )
    .slice(0, MAX_PROJECTS)) {
    facts.push({
      key: `project:${p.id}`,
      group: 'EXPERIENCE',
      label: p.name,
      text: [
        `Project ${p.name}`,
        clean(p.description),
        p.stack.length ? `Built with ${p.stack.join(', ')}` : '',
        ...p.metrics.map((m) => `Result: ${clean(m)}`),
      ]
        .filter(Boolean)
        .join('. '),
      markers: [p.name],
      signal: true,
      metrics: p.metrics.map(clean).filter(Boolean),
    });
  }
  for (const e of [...source.experiences]
    .sort((a, b) => rank(`experience:${a.id}`) - rank(`experience:${b.id}`))
    .slice(0, MAX_EXPERIENCES)) {
    facts.push({
      key: `experience:${e.id}`,
      group: 'EXPERIENCE',
      label: `${e.role} at ${e.organization}`,
      text: [`${e.role} at ${e.organization}`, clean(e.description)].filter(Boolean).join('. '),
      markers: [e.organization],
      signal: true,
    });
  }
  for (const k of [...source.skills]
    .filter((x) => x.backed)
    .sort((a, b) => rank(`skill:${a.skillId}`) - rank(`skill:${b.skillId}`))
    .slice(0, MAX_SKILLS)) {
    facts.push({
      key: `skill:${k.skillId}`,
      group: 'EXPERIENCE',
      label: k.name,
      text: `Skill ${k.name} (${k.proficiency.toLowerCase()}), backed by a project or experience`,
      markers: [k.name],
      signal: true,
    });
  }

  const c = source.company;
  facts.push({
    key: 'company.name',
    group: 'COMPANY',
    label: c.name,
    text: c.name,
    markers: [c.name],
    signal: false,
  });
  if (clean(c.about)) {
    facts.push({
      key: 'company.about',
      group: 'COMPANY',
      label: 'What it does',
      text: clean(c.about),
      markers: [],
      signal: false,
    });
  }
  for (const [i, v] of c.products.slice(0, MAX_COMPANY_ITEMS).entries()) {
    facts.push({
      key: `company.product:${i}`,
      group: 'COMPANY',
      label: v,
      text: `Product: ${v}`,
      markers: [v],
      signal: true,
    });
  }
  for (const [i, v] of c.technologies.slice(0, MAX_COMPANY_ITEMS).entries()) {
    facts.push({
      key: `company.tech:${i}`,
      group: 'COMPANY',
      label: v,
      text: `Technology: ${v}`,
      markers: [v],
      signal: true,
    });
  }
  for (const [i, v] of c.locations.slice(0, MAX_COMPANY_ITEMS).entries()) {
    facts.push({
      key: `company.place:${i}`,
      group: 'COMPANY',
      label: v,
      text: `Based in ${v}`,
      markers: [v],
      signal: true,
    });
  }

  if (c.hiringSignal) {
    facts.push({
      key: 'company.hiring',
      group: 'COMPANY',
      label: 'Open roles listed',
      text: "The company's own pages listed open roles when they were read",
      markers: [],
      signal: false,
    });
  }

  const r = source.role;
  if (r) {
    facts.push({
      key: 'role.title',
      group: 'ROLE',
      label: r.title,
      text: `Role: ${r.title}${r.location ? ` (${r.location})` : ''}`,
      markers: [r.title],
      signal: false,
    });
    if (r.fromPosting) {
      facts.push({
        key: 'role.posting',
        group: 'ROLE',
        label: 'From a posting',
        text: 'The role comes from a job posting the company published',
        markers: [],
        signal: false,
      });
    }
    for (const [i, req] of [...r.requirements]
      .sort((a, b) => Number(b.isMandatory) - Number(a.isMandatory))
      .slice(0, 5)
      .entries()) {
      facts.push({
        key: `role.requirement:${i}`,
        group: 'ROLE',
        label: req.label,
        text: `The role asks for ${req.label}`,
        markers: [req.label],
        signal: false,
      });
    }
  }

  const t = source.contact;
  if (t) {
    facts.push({
      key: 'contact.name',
      group: 'CONTACT',
      label: t.name,
      text: t.name,
      markers: [t.name.split(/\s+/)[0] ?? t.name],
      signal: false,
    });
    if (clean(t.role)) {
      facts.push({
        key: 'contact.role',
        group: 'CONTACT',
        label: 'Their role',
        text: `${t.name} is ${clean(t.role)} at ${c.name}`,
        markers: [],
        signal: false,
      });
    }
  }

  if (clean(source.guidance)) {
    facts.push({
      key: 'student.note',
      group: 'STUDENT',
      label: 'Your note',
      text: clean(source.guidance),
      markers: [],
      signal: false,
    });
  }

  const links = [
    s.githubUrl,
    s.linkedinUrl,
    s.portfolioUrl,
    t?.email,
    c.websiteUrl,
    c.domain,
  ].filter((x): x is string => Boolean(x));
  return {
    facts,
    student: s,
    company: c,
    role: r,
    contact: t,
    allowedLinks: unique(
      links.map((l) =>
        l
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/\/$/, ''),
      ),
    ),
  };
}

// ---- checking a draft ---------------------------------------------------------

export type DraftIssueCode =
  | 'NUMBER'
  | 'NAME'
  | 'RELATIONSHIP'
  | 'HIRING'
  | 'LINK'
  | 'PLACEHOLDER'
  | 'UNKNOWN_FACT'
  | 'LENGTH'
  | 'EMPTY';

export interface DraftIssue {
  code: DraftIssueCode;
  /** `FIX` is a claim that is not supported; `CHECK` is worth a look. */
  severity: 'FIX' | 'CHECK';
  /** The words concerned. */
  found: string;
  /** One sentence for the student. */
  message: string;
}

const NUMBER_WORDS =
  /\b(one|two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|thousand)\s+(years?|months?|projects?|internships?|companies|teams?|users|customers|papers|hackathons)\b/gi;

const RELATIONSHIP =
  /\b(we (?:met|spoke|talked|chatted|connected|discussed)|our (?:conversation|call|chat|meeting|discussion)|as we discussed|following up on our|you (?:mentioned|told me|said)|i (?:spoke|talked|chatted) (?:with|to) you|met you|saw you (?:speak|present|at)|(?:great|nice) (?:meeting|speaking|talking) (?:with )?you|thanks for (?:your time|speaking|meeting))\b/i;

const HIRING =
  /\b(you(?:'re| are) hiring|is hiring|are hiring|(?:your|the) (?:open|current) (?:roles?|positions?|openings?)|your (?:job )?(?:posting|opening|listing)|(?:i )?saw (?:that )?you(?:'re| are) hiring|noticed (?:that )?you(?:'re| are) hiring)\b/i;

const POSTING_REFERENCE =
  /\b(your (?:job )?(?:posting|listing)|the (?:job )?posting|the role (?:you )?(?:posted|advertised|listed))\b/i;

/** Capitalised words that are ordinary English or email conventions, not claims. */
const COMMON_CAPS = new Set(
  [
    'i',
    "i'm",
    "i've",
    "i'd",
    "i'll",
    'hi',
    'hello',
    'dear',
    'thanks',
    'thank',
    'best',
    'regards',
    'sincerely',
    'cheers',
    'kind',
    'warm',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
    'ai',
    'ml',
    'api',
    'apis',
    'cs',
    'it',
    'ok',
    'team',
    'sir',
    'madam',
    'mr',
    'ms',
    'dr',
    'cv',
    'pdf',
    'github',
    'linkedin',
    'p.s',
    'ps',
    'subject',
    'internship',
    'intern',
    'engineer',
    'engineering',
    'developer',
  ].map((w) => w.toLowerCase()),
);

const WORD = /[A-Za-z][A-Za-z0-9+#.'-]*[A-Za-z0-9+#]|[A-Za-z]/g;

function vocabularyOf(ctx: DraftContext): Set<string> {
  const vocab = new Set<string>();
  const add = (text: string) => {
    for (const w of text.match(WORD) ?? []) vocab.add(w.toLowerCase());
  };
  for (const f of ctx.facts) add(`${f.text} ${f.label}`);
  add(ctx.company.name);
  add(ctx.student.name);
  if (ctx.contact) add(`${ctx.contact.name} ${ctx.contact.role ?? ''}`);
  if (ctx.role) add(ctx.role.title);
  return vocab;
}

function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, ''));
}

function allowedNumbers(ctx: DraftContext): Set<string> {
  const out = new Set<string>();
  for (const f of ctx.facts) for (const n of numbersIn(`${f.text} ${f.label}`)) out.add(n);
  if (ctx.student.graduationYear) out.add(String(ctx.student.graduationYear));
  return out;
}

export function checkDraft(
  draft: { subject: string; body: string },
  ctx: DraftContext,
  usedFacts?: readonly string[],
): DraftIssue[] {
  const issues: DraftIssue[] = [];
  const text = `${draft.subject}\n${draft.body}`;
  const body = draft.body;

  if (draft.subject.trim() === '' || body.trim() === '') {
    issues.push({
      code: 'EMPTY',
      severity: 'FIX',
      found: '',
      message: 'Add a subject and a message.',
    });
    return issues;
  }

  // Facts the model says it used must be ones it was given.
  if (usedFacts) {
    const known = new Set(ctx.facts.map((f) => f.key));
    for (const key of usedFacts) {
      if (!known.has(key)) {
        issues.push({
          code: 'UNKNOWN_FACT',
          severity: 'FIX',
          found: key,
          message: `It cites a fact that was not given: ${key}.`,
        });
      }
    }
  }

  // Figures.
  const allowed = allowedNumbers(ctx);
  const factText = ctx.facts.map((f) => f.text.toLowerCase()).join(' \n ');
  for (const n of unique(numbersIn(text))) {
    if (!allowed.has(n)) {
      issues.push({
        code: 'NUMBER',
        severity: 'FIX',
        found: n,
        message: `“${n}” is not a figure in your profile or the company’s details. Only use numbers you can stand behind.`,
      });
    }
  }
  for (const m of text.matchAll(NUMBER_WORDS)) {
    if (!factText.includes(m[0].toLowerCase())) {
      issues.push({
        code: 'NUMBER',
        severity: 'FIX',
        found: m[0],
        message: `“${m[0]}” is a claim that is not in your profile.`,
      });
    }
  }

  // Knowing the contact.
  const rel = RELATIONSHIP.exec(text);
  if (rel) {
    issues.push({
      code: 'RELATIONSHIP',
      severity: 'FIX',
      found: rel[0],
      message: `“${rel[0]}” suggests you have already spoken. Cold emails should not claim a connection that is not there.`,
    });
  }

  // Hiring.
  const hiring = HIRING.exec(text);
  if (hiring && !ctx.company.hiringSignal && !(ctx.role?.fromPosting ?? false)) {
    issues.push({
      code: 'HIRING',
      severity: 'FIX',
      found: hiring[0],
      message: `“${hiring[0]}” says they are hiring, and nothing ColdPrep read says so. Ask, rather than assume.`,
    });
  }
  const posting = POSTING_REFERENCE.exec(text);
  if (posting && !(ctx.role?.fromPosting ?? false)) {
    issues.push({
      code: 'HIRING',
      severity: 'FIX',
      found: posting[0],
      message: `“${posting[0]}” refers to a posting ColdPrep has not seen for this company.`,
    });
  }

  // Links and addresses.
  for (const l of unique(
    text.match(/(?:https?:\/\/|www\.)[^\s)>,]+|[\w.+-]+@[\w-]+\.[\w.-]+/gi) ?? [],
  )) {
    const key = l
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, '');
    if (!ctx.allowedLinks.some((a) => key.includes(a) || a.includes(key))) {
      issues.push({
        code: 'LINK',
        severity: 'FIX',
        found: l,
        message: `“${l}” is not one of your own links or the company’s. Use only links from your profile.`,
      });
    }
  }

  // Leftover template text.
  const placeholder = /\[[^\]\n]{1,40}\]|\{\{[^}]*\}\}|<[A-Za-z ]{2,30}>|\bXXX\b|\bTODO\b/.exec(
    text,
  );
  if (placeholder) {
    issues.push({
      code: 'PLACEHOLDER',
      severity: 'FIX',
      found: placeholder[0],
      message: `“${placeholder[0]}” looks like a gap left to fill in.`,
    });
  }

  // Names and technologies that are in none of the facts.
  const vocab = vocabularyOf(ctx);
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    // "Re:" in front of a subject is not a word of its own: the word after it still starts the line.
    const words = line.replace(/^\s*(re|fwd?):\s*/i, '').match(WORD) ?? [];
    for (const [i, raw] of words.entries()) {
      if (i === 0) continue; // the first word of a line is capitalised by habit
      const w = raw.replace(/[.'-]+$/, '');
      const lower = w.toLowerCase();
      const looksNamed = /^[A-Z]/.test(w) || /[a-z][A-Z]/.test(w) || /[+#]/.test(w);
      if (!looksNamed || w.length < 2) continue;
      if (vocab.has(lower) || COMMON_CAPS.has(lower) || seen.has(lower)) continue;
      // The previous word ends a sentence: capitalised by grammar, not by being a name.
      const before = line.slice(0, line.indexOf(raw)).trimEnd();
      if (/[.!?]$/.test(before) && /^[A-Z][a-z]+$/.test(w)) continue;
      seen.add(lower);
      issues.push({
        code: 'NAME',
        severity: 'FIX',
        found: w,
        message: `“${w}” is not in your profile or the company’s details. If it is true, add it to your profile first.`,
      });
    }
  }

  // Length.
  const words = body.trim().split(/\s+/).length;
  if (words > 260) {
    issues.push({
      code: 'LENGTH',
      severity: 'CHECK',
      found: `${words} words`,
      message: `At ${words} words this is long for a first email. Shorter gets read.`,
    });
  }
  if (draft.subject.length > 90) {
    issues.push({
      code: 'LENGTH',
      severity: 'CHECK',
      found: 'subject',
      message: 'The subject is long and may be cut off.',
    });
  }
  return issues;
}

export const blocking = (issues: readonly DraftIssue[]): DraftIssue[] =>
  issues.filter((i) => i.severity === 'FIX');

// ---- personalization --------------------------------------------------------

export interface PersonalizationSignal {
  key: string;
  label: string;
  used: boolean;
}

export interface Personalization {
  company: PersonalizationSignal[];
  experience: PersonalizationSignal[];
  roleMentioned: boolean | null;
  contactNamed: boolean | null;
  strength: number;
  /** What each part contributed, so the figure explains itself. */
  parts: { label: string; points: number; max: number }[];
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (text: string, marker: string): boolean =>
  marker.trim().length >= 2 &&
  new RegExp(`(^|[^A-Za-z0-9+#])${escape(marker.trim())}($|[^A-Za-z0-9+#])`, 'i').test(text);

/**
 * How much of the available context a draft draws on. It counts what is in the
 * text (a company detail mentioned, a project named, the contact greeted by name),
 * so editing the draft changes it honestly.
 */
export function personalization(
  ctx: DraftContext,
  draft: { subject: string; body: string },
): Personalization {
  const text = `${draft.subject}\n${draft.body}`;
  const signalsOf = (group: DraftFactGroup): PersonalizationSignal[] =>
    ctx.facts
      .filter((f) => f.group === group && f.signal)
      .map((f) => ({ key: f.key, label: f.label, used: f.markers.some((m) => mentions(text, m)) }));

  const company = signalsOf('COMPANY');
  const experience = signalsOf('EXPERIENCE');
  const roleMentioned = ctx.role ? mentions(text, ctx.role.title) : null;
  const first = ctx.contact?.name.split(/\s+/)[0];
  const contactNamed =
    ctx.contact && first ? mentions(draft.body.split('\n').slice(0, 2).join(' '), first) : null;

  const usedCompany = company.filter((c) => c.used).length;
  const usedExp = experience.filter((c) => c.used).length;
  const parts = [
    { label: 'Greets the contact by name', points: contactNamed ? 15 : 0, max: 15 },
    { label: 'Names the role', points: roleMentioned ? 20 : 0, max: 20 },
    {
      label: 'Draws on what the company does',
      points: usedCompany >= 2 ? 35 : usedCompany === 1 ? 20 : 0,
      max: 35,
    },
    {
      label: 'Draws on your relevant work',
      points: usedExp >= 2 ? 30 : usedExp === 1 ? 20 : 0,
      max: 30,
    },
  ];
  return {
    company,
    experience,
    roleMentioned,
    contactNamed,
    strength: parts.reduce((n, p) => n + p.points, 0),
    parts,
  };
}

// ---- the plain draft --------------------------------------------------------

const list = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export interface TemplateDraft {
  subject: string;
  body: string;
  /** The keys of the facts it drew on. */
  usedFacts: string[];
}

/**
 * An email written from the facts alone, with no model. It is plain on purpose: it
 * is the draft you get when no model is available or a model's draft would not
 * pass the checks, and it never says anything the facts do not.
 */
export function templateDraft(ctx: DraftContext): TemplateDraft {
  const used: string[] = ['student.name', 'company.name'];
  const first = ctx.contact?.name.split(/\s+/)[0];
  if (ctx.contact) used.push('contact.name');
  const greeting = first ? `Hi ${first},` : `Hello ${ctx.company.name} team,`;

  const intro = ctx.role
    ? `I'm writing about the ${ctx.role.title} role at ${ctx.company.name}.`
    : `I'm writing to introduce myself and to learn more about ${ctx.company.name}.`;
  if (ctx.role) used.push('role.title');

  const products = ctx.facts.filter((f) => f.key.startsWith('company.product:'));
  const tech = ctx.facts.filter((f) => f.key.startsWith('company.tech:'));
  let why = '';
  if (products[0]) {
    why = `I was interested to see what ${ctx.company.name} is building with ${products[0].label}.`;
    used.push(products[0].key);
  } else if (tech.length > 0) {
    why = `I noticed ${ctx.company.name} works with ${list(tech.slice(0, 2).map((t) => t.label))}.`;
    used.push(...tech.slice(0, 2).map((t) => t.key));
  }

  const s = ctx.student;
  const study = [s.degree, s.branch].filter(Boolean).join(' ');
  const who = [
    `I'm ${s.name}`,
    study || s.college
      ? `${study ? `a ${study} student` : 'a student'}${s.college ? ` at ${s.college}` : ''}${s.graduationYear ? `, graduating in ${s.graduationYear}` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  if (study || s.college) used.push('student.education');

  const projects = ctx.facts.filter((f) => f.key.startsWith('project:'));
  const skills = ctx.facts.filter((f) => f.key.startsWith('skill:'));
  const experiences = ctx.facts.filter((f) => f.key.startsWith('experience:'));
  const evidence: string[] = [];
  const project = projects[0];
  if (project) {
    const metric = project.metrics?.[0];
    evidence.push(`One thing I have built is ${project.label}${metric ? `: ${metric}` : ''}.`);
    used.push(project.key);
  } else if (experiences[0]) {
    evidence.push(`I have worked as ${experiences[0].label}.`);
    used.push(experiences[0].key);
  }
  if (skills.length > 0) {
    evidence.push(`I am comfortable with ${list(skills.slice(0, 3).map((k) => k.label))}.`);
    used.push(...skills.slice(0, 3).map((k) => k.key));
  }

  const ask = ctx.role
    ? 'I would be glad to share more about my work, and to hear whether there is a good person to speak to about this role.'
    : 'I would be glad to share more about my work, and to hear whether there is a good person to speak to about opportunities for students.';

  const sign = [`Best,`, s.name, s.portfolioUrl ?? s.githubUrl ?? ''].filter(Boolean).join('\n');
  const paragraphs = [
    greeting,
    [intro, why].filter(Boolean).join(' '),
    [`${who}.`, ...evidence].join(' '),
    `${ask} Thank you for your time.`,
    sign,
  ];
  return {
    subject: ctx.role
      ? `${ctx.role.title} at ${ctx.company.name}`
      : `Interested in ${ctx.company.name}`,
    body: paragraphs.join('\n\n'),
    usedFacts: unique(used),
  };
}
