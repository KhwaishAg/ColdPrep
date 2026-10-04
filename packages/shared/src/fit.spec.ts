import { describe, expect, it } from 'vitest';
import {
  assessFit,
  bandFor,
  describeFit,
  type FitProfileInput,
  type FitRequirementInput,
  type FitSkillInput,
} from './fit';

const NOW = new Date('2026-10-04T00:00:00Z');

const skill = (
  over: Partial<FitSkillInput> & { name: string; skillId: string },
): FitSkillInput => ({
  slug: over.name.toLowerCase(),
  aliases: [],
  proficiency: 'PROFICIENT',
  yearsUsed: null,
  evidence: [{ type: 'PROJECT', id: 'p1', name: 'Ticket router' }],
  ...over,
});

const profile = (over: Partial<FitProfileInput> = {}): FitProfileInput => ({
  degree: 'B.Tech',
  branch: 'CSE',
  graduationYear: 2026,
  cgpa: 8.4,
  cgpaScale: 10,
  preferredLocations: ['Bengaluru', 'Hyderabad'],
  targetEmployment: 'BOTH',
  skills: [
    skill({ name: 'Python', skillId: 'k-python', aliases: ['py'], proficiency: 'ADVANCED' }),
    skill({ name: 'React', skillId: 'k-react', aliases: ['reactjs', 'react.js'] }),
    skill({ name: 'SQL', skillId: 'k-sql', evidence: [], proficiency: 'PROFICIENT' }),
    skill({ name: 'Java', skillId: 'k-java', proficiency: 'FAMILIAR', yearsUsed: 1 }),
  ],
  projects: [
    {
      id: 'p1',
      name: 'Ticket router',
      description: 'Routes helpdesk tickets using a small classifier and a REST API.',
      stack: ['Python', 'PostgreSQL', 'FastAPI'],
      metrics: ['Cut triage time from 3 hours to 25 minutes'],
    },
  ],
  experiences: [
    {
      id: 'e1',
      organization: 'Acme Labs',
      role: 'Backend intern',
      description: 'Built internal tools with Docker.',
      startDate: '2025-05-01T00:00:00Z',
      endDate: '2025-08-01T00:00:00Z',
      isCurrent: false,
    },
  ],
  ...over,
});

let n = 0;
const req = (over: Partial<FitRequirementInput> & { label: string }): FitRequirementInput => ({
  id: `r${(n += 1)}`,
  rawText: over.label,
  kind: 'SKILL',
  isMandatory: true,
  minYears: null,
  skillId: null,
  ...over,
});

const OPP = { type: 'INTERNSHIP', location: 'Bengaluru', workMode: 'ONSITE' };
const run = (requirements: FitRequirementInput[], p = profile()) =>
  assessFit({ profile: p, requirements, opportunity: OPP, now: NOW });

describe('skills the student lists', () => {
  it('matches by catalogue id and by name or alias, and names the evidence', () => {
    const r = run([
      req({ label: 'Python', skillId: 'k-python' }),
      req({ label: 'ReactJS' }),
      req({ label: 'Strong Python skills' }),
    ]);
    expect(r.evidence.map((e) => e.requirement).sort()).toEqual([
      'Python',
      'ReactJS',
      'Strong Python skills',
    ]);
    const python = r.evidence.find((e) => e.requirement === 'Python');
    expect(python).toMatchObject({
      strength: 'STRONG',
      evidenceType: 'PROJECT',
      evidenceName: 'Ticket router',
    });
    expect(python?.how).toContain('backed by Ticket router');
  });

  it('counts a skill with nothing behind it for less, and says so', () => {
    const r = run([req({ label: 'SQL' })]);
    const e = r.evidence[0];
    expect(e).toMatchObject({ unsupported: true, strength: 'GOOD' });
    expect(e?.how).toContain('nothing in your profile backs it up');
    expect(r.gaps[0]).toMatchObject({ severity: 'MEDIUM' });
    expect(r.gaps[0]?.suggestion).toContain('Link a project or experience');
  });

  it('treats a low proficiency as a partial match with a way to improve', () => {
    const p = profile({
      skills: [skill({ name: 'Java', skillId: 'k-java', proficiency: 'AWARE' })],
    });
    const r = run([req({ label: 'Java' })], p);
    expect(r.evidence[0]?.strength).toBe('PARTIAL');
    expect(r.gaps.some((g) => g.requirement === 'Java')).toBe(true);
  });
});

describe('skills found elsewhere in the profile', () => {
  it('finds a technology in a project stack that is not listed as a skill', () => {
    const r = run([req({ label: 'FastAPI', isMandatory: false })]);
    expect(r.evidence[0]).toMatchObject({
      evidenceType: 'PROJECT',
      evidenceName: 'Ticket router',
      strength: 'GOOD',
    });
    expect(r.gaps[0]?.suggestion).toContain('Add FastAPI to your skills');
  });

  it('finds a mention in a description or an experience, more weakly', () => {
    const r = run([req({ label: 'Docker' }), req({ label: 'classifier' })]);
    expect(r.evidence.find((e) => e.requirement === 'Docker')).toMatchObject({
      evidenceType: 'EXPERIENCE',
      evidenceName: 'Acme Labs',
      strength: 'PARTIAL',
    });
    expect(r.evidence.find((e) => e.requirement === 'classifier')?.evidenceType).toBe('PROJECT');
  });

  it('does not match a short word inside another', () => {
    const r = run([req({ label: 'Go' })]);
    expect(r.evidence).toHaveLength(0);
    expect(r.gaps[0]?.reason).toBe('Go is not in your profile.');
  });
});

describe('what is missing', () => {
  it('is a gap with a reason and a suggestion that does not invent anything', () => {
    const r = run([req({ label: 'Kubernetes' }), req({ label: 'Terraform', isMandatory: false })]);
    expect(r.evidence).toHaveLength(0);
    const [high, low] = r.gaps;
    expect(high).toMatchObject({ requirement: 'Kubernetes', severity: 'HIGH' });
    expect(low).toMatchObject({ requirement: 'Terraform', severity: 'LOW' });
    expect(high?.suggestion).toContain('If you have used Kubernetes');
    expect(r.unplaced.map((u) => u.label)).toEqual(['Kubernetes', 'Terraform']);
  });

  it('puts the serious gaps first', () => {
    const r = run([req({ label: 'Terraform', isMandatory: false }), req({ label: 'Kubernetes' })]);
    expect(r.gaps.map((g) => g.severity)).toEqual(['HIGH', 'LOW']);
  });
});

describe('the score', () => {
  it('is the weighted share covered, with required counting three times a nice-to-have', () => {
    // Python strong (1.0 x3), Kubernetes missing (0 x3), Terraform missing (0 x1), React proficient+evidence (0.8 x1)
    const r = run([
      req({ label: 'Python' }),
      req({ label: 'Kubernetes' }),
      req({ label: 'Terraform', isMandatory: false }),
      req({ label: 'React', isMandatory: false }),
    ]);
    expect(r.scoredCount).toBe(4);
    expect(r.score).toBe(Math.round((100 * (3 * 1 + 0 + 0 + 0.8)) / 8));
    expect(r.band).toBe('PARTIAL');
  });

  it('is strong when almost everything is covered', () => {
    const r = run([
      req({ label: 'Python' }),
      req({ label: 'React' }),
      req({ label: 'FastAPI', isMandatory: false }),
    ]);
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.band).toBe('STRONG');
  });

  it('is withheld when the role lists too little to judge', () => {
    const r = run([req({ label: 'Python' }), req({ label: 'React' })]);
    expect(r.score).toBeNull();
    expect(r.band).toBeNull();
    expect(describeFit(r)).toContain('too few requirements');
  });

  it('does not count responsibilities, which describe the work', () => {
    const r = run([
      req({ label: 'Python' }),
      req({ label: 'Build APIs', kind: 'RESPONSIBILITY' }),
      req({ label: 'Collaborate', kind: 'OTHER' }),
    ]);
    expect(r.scoredCount).toBe(1);
  });

  it('bands', () => {
    expect([
      bandFor(95),
      bandFor(80),
      bandFor(79),
      bandFor(60),
      bandFor(59),
      bandFor(40),
      bandFor(39),
      bandFor(0),
    ]).toEqual(['STRONG', 'STRONG', 'GOOD', 'GOOD', 'PARTIAL', 'PARTIAL', 'STRETCH', 'STRETCH']);
  });
});

describe('years of experience', () => {
  it('compares with the years recorded for the skill', () => {
    const p = profile({ skills: [skill({ name: 'Java', skillId: 'k-java', yearsUsed: 3 })] });
    const ok = run([req({ label: '2+ years of Java', kind: 'EXPERIENCE', minYears: 2 })], p);
    expect(ok.evidence[0]).toMatchObject({ strength: 'STRONG' });
    const short = run([req({ label: '5+ years of Java', kind: 'EXPERIENCE', minYears: 5 })], p);
    expect(short.evidence[0]?.how).toContain('3 years of Java');
    expect(short.gaps[0]?.suggestion).toContain('Projects and internships still count');
  });

  it('asks for the years when the skill has none recorded', () => {
    const r = run([req({ label: '1+ years of Python', kind: 'EXPERIENCE', minYears: 1 })]);
    expect(r.evidence[0]?.how).toContain('not how long you have used it');
  });

  it('uses the experience section for years in general', () => {
    const r = run([req({ label: '3+ years of experience', kind: 'EXPERIENCE', minYears: 3 })]);
    expect(r.gaps[0]?.reason).toContain('adds up to about 0.3');
  });

  it('says to check it yourself when no number is stated', () => {
    const r = run([req({ label: 'Relevant experience', kind: 'EXPERIENCE' })]);
    expect(r.scoredCount).toBe(0);
    expect(r.notes[0]).toMatchObject({ kind: 'CHECK' });
  });
});

describe('qualifications and eligibility', () => {
  it('checks a graduation year', () => {
    const met = run([req({ label: 'Class of 2026', kind: 'ELIGIBILITY' })]);
    expect(met.evidence[0]).toMatchObject({ evidenceType: 'EDUCATION', strength: 'STRONG' });
    const miss = run([
      req({ label: 'Graduating in 2027', rawText: 'Graduating in 2027', kind: 'ELIGIBILITY' }),
    ]);
    expect(miss.gaps[0]).toMatchObject({ severity: 'HIGH' });
    expect(miss.gaps[0]?.reason).toContain('you graduate in 2026');
  });

  it('checks a minimum CGPA on either scale, against the student’s own scale', () => {
    const ok = run([req({ label: 'Minimum 7.5 CGPA', kind: 'ELIGIBILITY' })]);
    expect(ok.evidence[0]?.how).toContain('8.4 out of 10');
    const percent = run([req({ label: '70% aggregate', kind: 'ELIGIBILITY' })]);
    expect(percent.evidence[0]).toBeTruthy();
    const high = run([req({ label: 'CGPA of 9 or above', kind: 'ELIGIBILITY' })]);
    expect(high.gaps[0]?.reason).toContain('CGPA is 8.4 out of 10');
    const fourScale = run(
      [req({ label: '3.5 GPA', kind: 'ELIGIBILITY' })],
      profile({ cgpa: 3.8, cgpaScale: 4 }),
    );
    expect(fourScale.evidence[0]).toBeTruthy();
  });

  it('checks the branch, leniently when the role says "or related"', () => {
    const met = run([req({ label: 'B.Tech in Computer Science', kind: 'QUALIFICATION' })]);
    expect(met.evidence[0]).toBeTruthy();
    const miss = run(
      [req({ label: 'Computer Science graduates', kind: 'QUALIFICATION' })],
      profile({ branch: 'Mechanical' }),
    );
    expect(miss.gaps[0]?.reason).toContain('your branch is Mechanical');
    const related = run(
      [req({ label: 'Computer Science or a related field', kind: 'QUALIFICATION' })],
      profile({ branch: 'Mechanical' }),
    );
    expect(related.gaps).toHaveLength(0);
    expect(related.notes.some((x) => x.kind === 'CHECK')).toBe(true);
  });

  it('recognises a final-year student', () => {
    const r = run([req({ label: 'Currently in the final year of a B.Tech', kind: 'ELIGIBILITY' })]);
    expect(r.evidence[0]).toMatchObject({ strength: 'STRONG' });
    const early = run(
      [req({ label: 'Currently in the final year', kind: 'ELIGIBILITY' })],
      profile({ graduationYear: 2029 }),
    );
    expect(early.gaps[0]).toBeTruthy();
  });

  it('asks for what it cannot check, and does not score it', () => {
    const r = run(
      [req({ label: 'Minimum 7.5 CGPA', kind: 'ELIGIBILITY' })],
      profile({ cgpa: null }),
    );
    expect(r.scoredCount).toBe(0);
    expect(r.notes[0]?.text).toContain('Add your CGPA');
    const vague = run([req({ label: 'Strong communication', kind: 'QUALIFICATION' })]);
    expect(vague.scoredCount).toBe(0);
    expect(vague.notes[0]?.kind).toBe('CHECK');
  });
});

describe('matches a model proposed', () => {
  const requirements = [
    req({ label: 'Distributed systems' }),
    req({ label: 'Kubernetes' }),
    req({ label: 'Python' }),
  ];

  it('count for less, say so, and keep the quote', () => {
    const r = assessFit({
      profile: profile(),
      requirements,
      opportunity: OPP,
      now: NOW,
      aiMatches: [
        {
          requirementId: requirements[0]?.id as string,
          itemType: 'PROJECT',
          itemId: 'p1',
          itemName: 'Ticket router',
          strength: 'PARTIAL',
          quote: 'REST API',
        },
      ],
    });
    const e = r.evidence.find((x) => x.requirement === 'Distributed systems');
    expect(e).toMatchObject({ viaAi: true, strength: 'PARTIAL', quote: 'REST API' });
    expect(r.unplaced.map((u) => u.label)).toEqual(['Kubernetes']);
  });

  it('never override a match the rules already made', () => {
    const python = requirements[2] as FitRequirementInput;
    const r = assessFit({
      profile: profile(),
      requirements,
      opportunity: OPP,
      now: NOW,
      aiMatches: [
        {
          requirementId: python.id,
          itemType: 'PROJECT',
          itemId: 'p1',
          itemName: 'x',
          strength: 'PARTIAL',
          quote: 'q',
        },
      ],
    });
    expect(r.evidence.find((e) => e.requirement === 'Python')?.viaAi).toBe(false);
  });
});

describe('preferences', () => {
  it('are noted, not scored', () => {
    const base = [req({ label: 'Python' }), req({ label: 'React' }), req({ label: 'SQL' })];
    const near = run(base);
    expect(near.notes.find((x) => x.text.includes('preferred places'))?.kind).toBe('INFO');
    const far = assessFit({
      profile: profile(),
      requirements: base,
      opportunity: { ...OPP, location: 'Delhi' },
      now: NOW,
    });
    expect(far.notes.find((x) => x.kind === 'PREFERENCE')?.text).toContain('Delhi');
    expect(far.score).toBe(near.score);
    const wrongKind = assessFit({
      profile: profile({ targetEmployment: 'FULL_TIME' }),
      requirements: base,
      opportunity: OPP,
      now: NOW,
    });
    expect(wrongKind.notes.some((x) => x.text.includes('looking for full-time'))).toBe(true);
    const remote = assessFit({
      profile: profile(),
      requirements: base,
      opportunity: { ...OPP, workMode: 'REMOTE' },
      now: NOW,
    });
    expect(remote.notes.some((x) => x.text === 'This role is remote.')).toBe(true);
  });
});

describe('reading a result', () => {
  it('names the biggest gap', () => {
    const r = run([
      req({ label: 'Python' }),
      req({ label: 'React' }),
      req({ label: 'Kubernetes' }),
    ]);
    const text = describeFit(r);
    expect(text).toContain('The biggest gap is Kubernetes.');
    expect(text).toMatch(/of the 3 requirements/);
  });

  it('with nothing to compare, is a gap-free empty result', () => {
    const r = run([]);
    expect(r).toMatchObject({ score: null, evidence: [], gaps: [] });
  });
});
