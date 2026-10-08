import {
  buildDraftContext,
  checkDraft,
  personalization,
  templateDraft,
  type DraftSource,
} from '@coldprep/shared';

/**
 * What the composer is served in the end-to-end specs: a fictional student writing to
 * a fictional contact, built by the real draft rules so the checks and the panel are the
 * genuine ones.
 */
export const SOURCE: DraftSource = {
  student: {
    name: 'Asha Rao',
    headline: null,
    summary: null,
    college: 'NIT Warangal',
    degree: 'B.Tech',
    branch: 'CSE',
    graduationYear: 2027,
    githubUrl: null,
    linkedinUrl: null,
    portfolioUrl: null,
  },
  projects: [
    {
      id: 'p1',
      name: 'DriftWatch',
      description: 'Watches deployed models for data drift.',
      stack: ['Python'],
      metrics: ['Cut false alerts by 40%'],
      isHighlighted: true,
    },
  ],
  experiences: [],
  skills: [{ skillId: 'k1', name: 'Python', proficiency: 'ADVANCED', backed: true }],
  company: {
    name: 'XYZ AI',
    domain: 'xyz.ai',
    websiteUrl: 'https://xyz.ai',
    about: 'XYZ AI builds observability tools for machine learning.',
    products: ['ML observability'],
    technologies: ['Kubernetes'],
    locations: ['Bengaluru'],
    hiringSignal: false,
  },
  role: {
    title: 'ML Engineering Intern',
    type: 'INTERNSHIP',
    location: 'Bengaluru',
    fromPosting: true,
    requirements: [{ label: 'Python', isMandatory: true }],
  },
  contact: { name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
  relevantKeys: ['project:p1'],
};

export const context = buildDraftContext(SOURCE);
export const plain = templateDraft(context);

export const detail = (over: Record<string, unknown> = {}) => {
  const draft = { subject: plain.subject, body: plain.body };
  return {
    id: 'draft-1',
    status: 'DRAFT',
    subject: draft.subject,
    isDemo: false,
    updatedAt: '2026-10-07T10:00:00.000Z',
    company: { id: 'c1', name: 'XYZ AI', logoUrl: null, domain: 'xyz.ai' },
    contact: { id: 't1', name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
    opportunity: {
      id: 'o1',
      title: 'ML Engineering Intern',
      type: 'INTERNSHIP',
      location: 'Bengaluru',
    },
    draft: {
      id: 'd1',
      version: 1,
      ...draft,
      isAiGenerated: true,
      promptVersion: 'email-draft@1',
      modelVersion: 'draft-checks@1+test',
      groundingRefs: plain.usedFacts,
      editedByUserAt: null,
      createdAt: '2026-10-07T10:00:00.000Z',
    },
    versions: [
      {
        id: 'd1',
        version: 1,
        isAiGenerated: true,
        editedByUserAt: null,
        createdAt: '2026-10-07T10:00:00.000Z',
      },
    ],
    contacts: [
      { id: 't1', name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
      { id: 't2', name: 'Priya Nair', role: null, email: null },
    ],
    context,
    panel: personalization(context, draft),
    issues: checkDraft(draft, context),
    recipientHasEmail: true,
    stopped: false,
    followUpOfId: null,
    followUpOf: null,
    asFollowUp: null,
    followUps: [],
    guidance: null,
    attachments: [],
    resumes: [],
    sentAt: null,
    lastError: null,
    send: {
      available: false,
      reason:
        'Your email is not connected yet. Connect Gmail or Outlook in Settings to send. Until then, you can copy the message.',
      account: null,
    },
    messages: [],
    attempts: [],
    ...over,
  };
};
