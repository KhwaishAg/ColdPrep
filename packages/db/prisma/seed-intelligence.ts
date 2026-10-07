/**
 * Demo company intelligence (step 3.1, UI 43).
 *
 * Gives Company Detail something realistic to show: a summary on the AI surface,
 * the sources behind it, and a role with its requirements mapped to the skill
 * catalogue. Every row is `isDemo`, so the screen labels it and a real read
 * replaces it; none of it was fetched from the sites named, and the summary text
 * stays within what the demo company descriptions already say.
 */

import {
  DRAFT_ENGINE_VERSION,
  FIT_ENGINE_VERSION,
  assessFit,
  buildDraftContext,
  describeFit,
  templateDraft,
} from '@coldprep/shared';
import type { PrismaClient } from '../generated/prisma';
import { loadFitInputs, saveFitAssessment } from '../src/fit';
import { createOutreachWithDraft, loadDraftSource } from '../src/outreach';

interface DemoRequirement {
  rawText: string;
  label: string;
  kind: 'SKILL' | 'QUALIFICATION' | 'ELIGIBILITY' | 'EXPERIENCE';
  isMandatory: boolean;
  skillSlug?: string;
}

const AMAZON_REQUIREMENTS: DemoRequirement[] = [
  {
    rawText: 'Proficiency in at least one modern programming language such as Java or Python',
    label: 'Java',
    kind: 'SKILL',
    isMandatory: true,
    skillSlug: 'java',
  },
  {
    rawText: 'Proficiency in at least one modern programming language such as Java or Python',
    label: 'Python',
    kind: 'SKILL',
    isMandatory: true,
    skillSlug: 'python',
  },
  {
    rawText: 'Strong grounding in data structures and algorithms',
    label: 'Data structures & algorithms',
    kind: 'SKILL',
    isMandatory: true,
    skillSlug: 'dsa',
  },
  {
    rawText: 'Familiarity with distributed systems or cloud services is a plus',
    label: 'AWS',
    kind: 'SKILL',
    isMandatory: false,
    skillSlug: 'aws',
  },
  {
    rawText: 'Currently pursuing a Bachelor’s degree in Computer Science or a related field',
    label: 'B.Tech in Computer Science or related',
    kind: 'ELIGIBILITY',
    isMandatory: true,
  },
];

const ZOMATO_REQUIREMENTS: DemoRequirement[] = [
  {
    rawText: 'Hands-on experience building REST APIs',
    label: 'REST APIs',
    kind: 'SKILL',
    isMandatory: true,
    skillSlug: 'rest-api',
  },
  {
    rawText: 'Working knowledge of SQL and relational databases',
    label: 'SQL',
    kind: 'SKILL',
    isMandatory: true,
    skillSlug: 'sql',
  },
  {
    rawText: 'Experience with Node.js or Go',
    label: 'Node.js',
    kind: 'SKILL',
    isMandatory: false,
    skillSlug: 'nodejs',
  },
  {
    rawText: 'Exposure to FastAPI or Flask',
    label: 'FastAPI',
    kind: 'SKILL',
    isMandatory: false,
  },
];

export async function seedIntelligence(
  prisma: PrismaClient,
  userId: string,
  companyIdByDomain: Map<string | null, string>,
): Promise<void> {
  // Replace, never duplicate: the seed may run any number of times.
  await prisma.sourceReference.deleteMany({ where: { userId, isDemo: true } });
  await prisma.companySnapshot.deleteMany({ where: { userId, isDemo: true } });
  await prisma.requirement.deleteMany({ where: { opportunity: { userId, isDemo: true } } });

  const skills = new Map(
    (await prisma.skill.findMany({ select: { id: true, slug: true } })).map((s) => [s.slug, s.id]),
  );
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

  // ---- Amazon: a read of its site, with a role listed ---------------------------
  const amazon = companyIdByDomain.get('amazon.com');
  if (amazon) {
    const snapshot = await prisma.companySnapshot.create({
      data: {
        userId,
        companyId: amazon,
        isDemo: true,
        isAiGenerated: true,
        promptVersion: 'company-extraction@1',
        modelVersion: 'demo',
        confidence: 'HIGH',
        retrievedAt: daysAgo(3),
        hiringSignalFound: true,
        summary:
          'Amazon runs retail, logistics and cloud computing through AWS. Its campus engineering roles are filled through an online assessment and technical interviews.',
        data: {
          aiUsed: true,
          mode: 'COMPANY_URL',
          industry: 'E-commerce & cloud',
          products: ['AWS', 'Prime'],
          technologies: ['Java', 'Python'],
          locations: ['Bengaluru', 'Hyderabad'],
          openRoles: [
            {
              title: 'Software Development Engineer Intern',
              quote: 'Software Development Engineer Intern, Bengaluru',
            },
          ],
          droppedUngrounded: 0,
        },
      },
    });
    await prisma.sourceReference.createMany({
      data: [
        {
          userId,
          companyId: amazon,
          snapshotId: snapshot.id,
          url: 'https://amazon.com/',
          title: 'Amazon',
          source: 'COMPANY_WEBSITE',
          excerpt: 'Amazon runs retail, logistics and cloud computing through AWS.',
          confidence: 'HIGH',
          retrievedAt: daysAgo(3),
          isDemo: true,
        },
        {
          userId,
          companyId: amazon,
          snapshotId: snapshot.id,
          url: 'https://amazon.com/careers',
          title: 'Careers at Amazon',
          source: 'CAREERS_PAGE',
          confidence: 'HIGH',
          retrievedAt: daysAgo(3),
          isDemo: true,
        },
        {
          userId,
          companyId: amazon,
          snapshotId: snapshot.id,
          url: 'https://amazon.com/about',
          title: 'About Amazon',
          source: 'COMPANY_WEBSITE',
          confidence: 'LOW',
          retrievedAt: daysAgo(3),
          fetchSkipped: true,
          skipReason: 'ROBOTS_DISALLOWED',
          isDemo: true,
        },
      ],
    });
    await attachRequirements(
      prisma,
      userId,
      amazon,
      'Software Development Engineer Intern',
      AMAZON_REQUIREMENTS,
      skills,
    );
  }

  // ---- Zomato: a role read from a posting ----------------------------------------
  const zomato = companyIdByDomain.get('zomato.com');
  if (zomato) {
    const ref = await prisma.sourceReference.create({
      data: {
        userId,
        companyId: zomato,
        url: 'https://zomato.com/careers/backend-intern',
        title: 'Backend Engineering Intern',
        source: 'JOB_POSTING',
        confidence: 'HIGH',
        retrievedAt: daysAgo(1),
        isDemo: true,
      },
    });
    await attachRequirements(
      prisma,
      userId,
      zomato,
      'Backend Engineering Intern',
      ZOMATO_REQUIREMENTS,
      skills,
      ref.id,
    );
  }
  console.log('  demo company intelligence: 1 sourced read, 2 roles with requirements');
}

async function attachRequirements(
  prisma: PrismaClient,
  userId: string,
  companyId: string,
  title: string,
  rows: DemoRequirement[],
  skills: Map<string, string>,
  sourceReferenceId?: string,
): Promise<void> {
  const opportunity = await prisma.opportunity.findFirst({ where: { userId, companyId, title } });
  if (!opportunity) return;
  await prisma.requirement.createMany({
    data: rows.map((row, order) => ({
      opportunityId: opportunity.id,
      rawText: row.rawText,
      label: row.label,
      kind: row.kind,
      isMandatory: row.isMandatory,
      skillId: row.skillSlug ? (skills.get(row.skillSlug) ?? null) : null,
      confidence: 'HIGH' as const,
      sortOrder: order,
      sourceReferenceId: sourceReferenceId ?? null,
    })),
  });
}

/**
 * Demo fit assessments (step 3.2): worked out by the real engine from the demo
 * profile, so the screen shows what a student would actually see. Replaced, never
 * duplicated, on every run.
 */
export async function seedFit(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.fitAssessment.deleteMany({ where: { userId, isDemo: true } });
  const opportunities = await prisma.opportunity.findMany({
    where: { userId, isDemo: true, requirements: { some: {} } },
    select: { id: true },
  });
  let made = 0;
  for (const { id } of opportunities) {
    const loaded = await loadFitInputs(prisma, userId, id);
    if (!loaded || !loaded.profileReady) continue;
    const result = assessFit({
      profile: loaded.profile,
      requirements: loaded.requirements,
      opportunity: loaded.opportunity,
    });
    await saveFitAssessment(prisma, {
      userId,
      opportunityId: id,
      result,
      summary: describeFit(result),
      summaryIsAi: false,
      digest: loaded.digest,
      modelVersion: FIT_ENGINE_VERSION,
      promptVersion: null,
      isDemo: true,
    });
    made += 1;
  }
  console.log(`  demo fit: ${made} assessments from the demo profile`);
}

/**
 * A demo email draft (step 3.3): written by the real plain-draft rules from the demo
 * profile, to a demo contact, so the composer opens on something that checks out.
 */
export async function seedOutreach(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.outreach.deleteMany({ where: { userId, isDemo: true } });
  const opportunity = await prisma.opportunity.findFirst({
    where: { userId, isDemo: true, company: { domain: 'amazon.com' } },
    select: { id: true, companyId: true },
  });
  if (!opportunity) return;

  let contact = await prisma.contact.findFirst({
    where: { userId, companyId: opportunity.companyId, isDemo: true },
  });
  contact ??= await prisma.contact.create({
    data: {
      userId,
      companyId: opportunity.companyId,
      name: 'Priya Menon',
      role: 'University recruiting',
      email: 'priya.menon@example.com',
      isDemo: true,
    },
  });

  const loaded = await loadDraftSource(prisma, userId, {
    opportunityId: opportunity.id,
    contactId: contact.id,
  });
  if (!loaded.ok) return;
  const draft = templateDraft(buildDraftContext(loaded.source));
  await createOutreachWithDraft(prisma, loaded.target, {
    userId,
    subject: draft.subject,
    body: draft.body,
    isAiGenerated: false,
    modelVersion: DRAFT_ENGINE_VERSION,
    groundingRefs: draft.usedFacts,
    isDemo: true,
  });
  console.log('  demo outreach: 1 plain draft from the demo profile');
}
