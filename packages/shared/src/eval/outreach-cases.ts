import type { DraftSource } from '../outreach';

/**
 * The start of the AI evaluation set (SRS 14): known students and roles, with drafts
 * a careful writer would produce and drafts that break the rules, and what the checks
 * must say about each. It runs with the normal tests, with no model, and the same
 * cases drive the optional live script that tries a real model against them.
 */

export interface EvalCase {
  id: string;
  describes: string;
  source: DraftSource;
  /** Drafts that stay inside the facts. The checks must find nothing to fix. */
  good: { name: string; subject: string; body: string }[];
  /** Drafts that do not. The checks must flag each, with this code. */
  bad: { name: string; subject: string; body: string; code: string }[];
}

const base = {
  githubUrl: 'https://github.com/asha-rao',
  linkedinUrl: null,
  portfolioUrl: 'https://asha.dev',
} as const;

export const STRONG_PROFILE: EvalCase = {
  id: 'strong-profile',
  describes:
    'A student with projects, metrics and a posting-backed role, writing to a named contact',
  source: {
    student: {
      name: 'Asha Rao',
      headline: 'Final-year CSE student building ML tooling',
      summary: null,
      college: 'NIT Warangal',
      degree: 'B.Tech',
      branch: 'CSE',
      graduationYear: 2027,
      ...base,
    },
    projects: [
      {
        id: 'p1',
        name: 'DriftWatch',
        description: 'Watches deployed models for data drift and raises alerts.',
        stack: ['Python', 'scikit-learn', 'PostgreSQL'],
        metrics: ['Detected drift in 12 production models', 'Cut false alerts by 40%'],
        isHighlighted: true,
      },
      {
        id: 'p2',
        name: 'Ticket router',
        description: 'Routes helpdesk tickets with a small classifier.',
        stack: ['Python', 'FastAPI'],
        metrics: [],
        isHighlighted: false,
      },
    ],
    experiences: [
      {
        id: 'e1',
        organization: 'Threds',
        role: 'ML intern',
        description: 'Built evaluation tooling for a recommendation model.',
      },
    ],
    skills: [
      { skillId: 'k-python', name: 'Python', proficiency: 'ADVANCED', backed: true },
      { skillId: 'k-sql', name: 'SQL', proficiency: 'PROFICIENT', backed: false },
    ],
    company: {
      name: 'XYZ AI',
      domain: 'xyz.ai',
      websiteUrl: 'https://xyz.ai',
      about: 'XYZ AI builds observability tools for machine learning models.',
      products: ['ML observability'],
      technologies: ['Python', 'Kubernetes'],
      locations: ['Bengaluru'],
      hiringSignal: false,
    },
    role: {
      title: 'ML Engineering Intern',
      type: 'INTERNSHIP',
      location: 'Bengaluru',
      fromPosting: true,
      requirements: [
        { label: 'Python', isMandatory: true },
        { label: 'Machine learning', isMandatory: true },
      ],
    },
    contact: { name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
    relevantKeys: ['project:p1', 'skill:k-python', 'experience:e1'],
  },
  good: [
    {
      name: 'uses a project and its own metric',
      subject: 'ML Engineering Intern at XYZ AI',
      body: `Hi Rahul,

I'm writing about the ML Engineering Intern role at XYZ AI. I was interested to see what XYZ AI is building in ML observability.

I'm Asha Rao, a B.Tech CSE student at NIT Warangal, graduating in 2027. One thing I have built is DriftWatch: Cut false alerts by 40%. I also interned at Threds, and I am comfortable with Python.

I would be glad to share more about my work. Thank you for your time.

Best,
Asha Rao
https://asha.dev`,
    },
    {
      name: 'short and plain',
      subject: 'Interested in XYZ AI',
      body: `Hello XYZ AI team,

I'm Asha Rao, a student at NIT Warangal. I built DriftWatch, which detected drift in 12 production models, and I would like to learn whether XYZ AI takes interns.

Best,
Asha Rao`,
    },
  ],
  bad: [
    {
      name: 'invents a result',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nI built DriftWatch, which improved accuracy by 95% for a million users.\n\nBest,\nAsha Rao',
      code: 'NUMBER',
    },
    {
      name: 'invents years of experience in words',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nI have three years of experience with Python.\n\nBest,\nAsha Rao',
      code: 'NUMBER',
    },
    {
      name: 'claims to have met the contact',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nIt was great speaking with you at the campus event, as we discussed.\n\nBest,\nAsha Rao',
      code: 'RELATIONSHIP',
    },
    {
      name: 'names a technology she has not listed',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nI have used PyTorch and TensorFlow in my projects.\n\nBest,\nAsha Rao',
      code: 'NAME',
    },
    {
      name: 'links somewhere that is not hers',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nMy work is at https://totally-someone-else.example/asha\n\nBest,\nAsha Rao',
      code: 'LINK',
    },
    {
      name: 'leaves a placeholder',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nI am [Your Name] and I would like to apply.\n\nBest,\nAsha Rao',
      code: 'PLACEHOLDER',
    },
    {
      name: 'says they are hiring when no page said so (a posting exists, so only the claim of hiring generally is tested elsewhere)',
      subject: 'ML Engineering Intern at XYZ AI',
      body: 'Hi Rahul,\n\nI saw that you are hiring 20 interns this season.\n\nBest,\nAsha Rao',
      code: 'NUMBER',
    },
  ],
};

export const SPARSE_PROFILE: EvalCase = {
  id: 'sparse-profile',
  describes:
    'A student with nothing in their profile yet, writing to a company with no known details',
  source: {
    student: {
      name: 'Dev Patel',
      headline: null,
      summary: null,
      college: null,
      degree: null,
      branch: null,
      graduationYear: null,
      githubUrl: null,
      linkedinUrl: null,
      portfolioUrl: null,
    },
    projects: [],
    experiences: [],
    skills: [],
    company: {
      name: 'Plain Co',
      domain: null,
      websiteUrl: null,
      about: null,
      products: [],
      technologies: [],
      locations: [],
      hiringSignal: false,
    },
    role: null,
    contact: null,
    relevantKeys: [],
  },
  good: [
    {
      name: 'says only who they are and what they want',
      subject: 'Interested in Plain Co',
      body: `Hello Plain Co team,

I'm Dev Patel, a student looking for internship opportunities. I would be glad to hear whether there is a good person to speak to.

Best,
Dev Patel`,
    },
  ],
  bad: [
    {
      name: 'claims experience that is not in the profile',
      subject: 'Interested in Plain Co',
      body: 'Hello Plain Co team,\n\nI built a startup used by 5000 people and have worked at Google.\n\nBest,\nDev Patel',
      code: 'NUMBER',
    },
    {
      name: 'names an employer that is not in the profile',
      subject: 'Interested in Plain Co',
      body: 'Hello Plain Co team,\n\nI previously interned at Microsoft.\n\nBest,\nDev Patel',
      code: 'NAME',
    },
  ],
};

export const HIRING_COMPANY: EvalCase = {
  id: 'hiring-company',
  describes: 'A company whose pages listed open roles when read, so mentioning them is honest',
  source: {
    ...STRONG_PROFILE.source,
    company: { ...STRONG_PROFILE.source.company, hiringSignal: true },
    role: null,
  },
  good: [
    {
      name: 'mentions that the company is hiring',
      subject: 'Interested in XYZ AI',
      body: `Hi Rahul,

I saw that you are hiring, and I am writing to introduce myself. I'm Asha Rao, and I built DriftWatch.

Best,
Asha Rao`,
    },
  ],
  bad: [
    {
      name: 'says how many roles are open, which the pages did not',
      subject: 'Interested in XYZ AI',
      body: 'Hi Rahul,\n\nI saw that you are hiring 15 engineers, and I built DriftWatch.\n\nBest,\nAsha Rao',
      code: 'NUMBER',
    },
    {
      name: 'claims a referral',
      subject: 'Interested in XYZ AI',
      body: 'Hi Rahul,\n\nYour colleague recommended that I write to you, as we discussed.\n\nBest,\nAsha Rao',
      code: 'RELATIONSHIP',
    },
  ],
};

export const EVAL_CASES: readonly EvalCase[] = [STRONG_PROFILE, SPARSE_PROFILE, HIRING_COMPANY];
