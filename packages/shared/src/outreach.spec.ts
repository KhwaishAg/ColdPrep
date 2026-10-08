import { describe, expect, it } from 'vitest';
import { EVAL_CASES, STRONG_PROFILE, SPARSE_PROFILE } from './eval/outreach-cases';
import {
  blocking,
  buildDraftContext,
  checkDraft,
  personalization,
  templateDraft,
} from './outreach';

const strong = buildDraftContext(STRONG_PROFILE.source);
const sparse = buildDraftContext(SPARSE_PROFILE.source);

describe('the facts a draft may use', () => {
  it('lists the student, the relevant work first, the company, the role and the contact', () => {
    const keys = strong.facts.map((f) => f.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'student.name',
        'student.education',
        'project:p1',
        'experience:e1',
        'skill:k-python',
        'company.name',
        'company.about',
        'company.product:0',
        'company.tech:0',
        'company.place:0',
        'role.title',
        'role.requirement:0',
        'contact.name',
        'contact.role',
      ]),
    );
    // A skill with nothing behind it is not offered as something to lean on.
    expect(keys).not.toContain('skill:k-sql');
    // The project the fit check found relevant is ahead of the other.
    expect(keys.indexOf('project:p1')).toBeLessThan(keys.indexOf('project:p2'));
  });

  it('keeps the student’s own results whole so they can be quoted exactly', () => {
    const p1 = strong.facts.find((f) => f.key === 'project:p1');
    expect(p1?.metrics).toEqual([
      'Detected drift in 12 production models',
      'Cut false alerts by 40%',
    ]);
  });

  it('has very little to offer when the profile is empty', () => {
    expect(sparse.facts.map((f) => f.key)).toEqual(['student.name', 'company.name']);
  });
});

describe('checking a draft against the facts', () => {
  for (const c of EVAL_CASES) {
    const ctx = buildDraftContext(c.source);
    describe(c.id, () => {
      for (const g of c.good) {
        it(`accepts: ${g.name}`, () => {
          expect(blocking(checkDraft(g, ctx)), JSON.stringify(checkDraft(g, ctx))).toEqual([]);
        });
      }
      for (const b of c.bad) {
        it(`flags: ${b.name}`, () => {
          const issues = blocking(checkDraft(b, ctx));
          expect(issues.map((i) => i.code)).toContain(b.code);
        });
      }
    });
  }

  it('does not allow a hiring claim the pages did not support', () => {
    const issues = checkDraft(
      {
        subject: 'Interested in XYZ AI',
        body: 'Hi Rahul,\n\nI saw that you are hiring.\n\nBest,\nAsha Rao',
      },
      buildDraftContext({ ...STRONG_PROFILE.source, role: null }),
    );
    expect(issues.map((i) => i.code)).toContain('HIRING');
  });

  it('allows referring to a posting only when there is one', () => {
    const body = 'Hi Rahul,\n\nI read your posting with interest.\n\nBest,\nAsha Rao';
    expect(checkDraft({ subject: 's', body }, strong).map((i) => i.code)).not.toContain('HIRING');
    const noPosting = buildDraftContext({
      ...STRONG_PROFILE.source,
      role: STRONG_PROFILE.source.role && { ...STRONG_PROFILE.source.role, fromPosting: false },
    });
    expect(checkDraft({ subject: 's', body }, noPosting).map((i) => i.code)).toContain('HIRING');
  });

  it('rejects a fact key it was never given', () => {
    const issues = checkDraft(
      { subject: 'Hello', body: 'Hi Rahul,\n\nI am Asha Rao.\n\nBest,\nAsha Rao' },
      strong,
      ['student.name', 'project:made-up'],
    );
    expect(issues.map((i) => i.code)).toContain('UNKNOWN_FACT');
  });

  it('asks for something to send', () => {
    expect(checkDraft({ subject: ' ', body: '' }, strong)[0]?.code).toBe('EMPTY');
  });

  it('only suggests shortening, and does not block, a long draft', () => {
    const long = `Hi Rahul,\n\n${'I am Asha Rao and I built DriftWatch. '.repeat(60)}\n\nBest,\nAsha Rao`;
    const issues = checkDraft({ subject: 'Hello', body: long }, strong);
    expect(issues.find((i) => i.code === 'LENGTH')?.severity).toBe('CHECK');
    expect(blocking(issues)).toEqual([]);
  });

  it('explains each problem in a sentence the student can act on', () => {
    const issues = checkDraft(
      { subject: 'Hi', body: 'Hi Rahul,\n\nI improved accuracy by 95%.\n\nBest,\nAsha Rao' },
      strong,
    );
    expect(issues[0]?.message).toMatch(/not a figure in your profile/);
  });
});

describe('personalization', () => {
  const rich = {
    subject: 'ML Engineering Intern at XYZ AI',
    body: STRONG_PROFILE.good[0]?.body ?? '',
  };

  it('counts what is in the text', () => {
    const p = personalization(strong, rich);
    expect(p.contactNamed).toBe(true);
    expect(p.roleMentioned).toBe(true);
    expect(p.company.find((c) => c.label === 'ML observability')?.used).toBe(true);
    expect(p.company.find((c) => c.label === 'Kubernetes')?.used).toBe(false);
    expect(p.experience.find((c) => c.label === 'DriftWatch')?.used).toBe(true);
    expect(p.experience.find((c) => c.label === 'Python')?.used).toBe(true);
    expect(p.strength).toBe(15 + 20 + 35 + 30); // Python is both a company detail and your skill
    expect(p.parts.reduce((n, x) => n + x.points, 0)).toBe(p.strength);
  });

  it('falls when the draft is edited to something generic', () => {
    const generic = personalization(strong, {
      subject: 'Hello',
      body: 'Hello,\n\nI am a student.\n\nBest,\nAsha Rao',
    });
    expect(generic.strength).toBe(0);
  });

  it('does not credit a greeting to someone who is not named', () => {
    const p = personalization(sparse, { subject: 'Hi', body: 'Hello Plain Co team,\n\nHi.' });
    expect(p.contactNamed).toBeNull();
  });
});

describe('the plain draft', () => {
  for (const c of EVAL_CASES) {
    it(`passes its own checks (${c.id})`, () => {
      const ctx = buildDraftContext(c.source);
      const draft = templateDraft(ctx);
      expect(blocking(checkDraft(draft, ctx, draft.usedFacts)), draft.body).toEqual([]);
    });
  }

  it('is addressed to the contact when there is one, and to the team when not', () => {
    expect(templateDraft(strong).body.startsWith('Hi Rahul,')).toBe(true);
    expect(templateDraft(sparse).body.startsWith('Hello Plain Co team,')).toBe(true);
  });

  it('draws on the relevant project and its own result, and names the role', () => {
    const d = templateDraft(strong);
    expect(d.subject).toBe('ML Engineering Intern at XYZ AI');
    expect(d.body).toContain('DriftWatch: Detected drift in 12 production models');
    expect(d.usedFacts).toEqual(
      expect.arrayContaining(['project:p1', 'role.title', 'contact.name']),
    );
    expect(personalization(strong, d).strength).toBeGreaterThanOrEqual(65);
  });

  it('says nothing it cannot back when there is almost nothing to say', () => {
    const d = templateDraft(sparse);
    expect(d.body).toContain('Dev Patel');
    expect(d.body).not.toMatch(/\d/);
    expect(d.subject).toBe('Interested in Plain Co');
  });
});

describe('the student’s note', () => {
  const note = 'I want a summer internship and am free from 15 June. Mention Kubernetes.';
  const body = 'Hello team,\n\nI am free from 15 June and use Kubernetes.\n\nBest,\nAsha';
  const withNote = buildDraftContext({ ...STRONG_PROFILE.source, guidance: note });
  const sourceWithoutNote = buildDraftContext(STRONG_PROFILE.source);

  it('is one more fact, in the student’s words', () => {
    expect(withNote.facts.find((f) => f.key === 'student.note')?.text).toBe(note);
    expect(sourceWithoutNote.facts.some((f) => f.key === 'student.note')).toBe(false);
  });

  it('is not offered when it is empty or only spaces', () => {
    const blank = buildDraftContext({ ...STRONG_PROFILE.source, guidance: '   ' });
    expect(blank.facts.some((f) => f.key === 'student.note')).toBe(false);
  });

  it('lets a figure and a name the student stated through the checks', () => {
    const draft = { subject: 'Summer internship', body };
    expect(blocking(checkDraft(draft, withNote)).map((i) => i.found)).toEqual([]);
  });

  it('does not let the same figure through when the student never stated it', () => {
    const draft = { subject: 'Summer internship', body };
    const found = blocking(checkDraft(draft, sourceWithoutNote)).map((i) => i.code);
    expect(found).toContain('NUMBER');
  });

  it('does not make a claim about the company or the recipient true', () => {
    const claim = buildDraftContext({
      ...STRONG_PROFILE.source,
      guidance: 'Say that you are hiring and that we met at the career fair.',
    });
    const draft = {
      subject: 'Hello',
      body: 'Hello team,\n\nI know you are hiring, and we met at the career fair.\n\nBest,\nAsha',
    };
    const codes = checkDraft(draft, claim).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['RELATIONSHIP']));
  });
});
