/**
 * Demo data (UI 43).
 *
 * UI 43 is specific: realistic placement scenarios for Amazon, Microsoft,
 * Google, Epsilon, ZS Associates, startups and AI/ML internships — and
 * "clearly structure it as demo/sample data". So every generated row carries
 * `isDemo`, which is what lets the UI label it and lets a real import replace
 * it without guessing.
 *
 * Phase 0 seeds only what Phase 0 built: the demo user, the normalised skill
 * and topic catalogues, the default board, and the companies and opportunities
 * the later screens will hang off. Each later step extends this file as its
 * screens arrive, rather than inventing data the screens cannot show.
 *
 * It is idempotent: every write is an upsert on a natural key, so running it
 * twice changes nothing and running it after a migration tops up what is
 * missing.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { PrismaClient } from '../generated/prisma';
import { DEFAULT_REMINDER_OFFSETS, describeRule, planReminders } from '@coldprep/shared';
import { createPgAdapter } from '../src/index';
import { seedFit, seedIntelligence, seedOutreach } from './seed-intelligence';
import { seedInbox } from './seed-inbox';
import { seedMemory } from './seed-memory';
import { seedPreparation } from './seed-preparation';

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, '../../../.env'), quiet: true });

const DEMO_EMAIL = process.env.DEV_AUTH_EMAIL ?? 'demo@coldprep.app';

const prisma = new PrismaClient({
  adapter: createPgAdapter(process.env.DATABASE_URL ?? '', 5),
});

// ---------------------------------------------------------------------------
// Catalogues. Shared across users and not demo data: these are the normalised
// vocabularies FR-022 maps job requirements onto and FR-061 builds plans from.
// ---------------------------------------------------------------------------

const SKILLS: readonly {
  slug: string;
  name: string;
  category:
    'LANGUAGE' | 'FRAMEWORK' | 'DATABASE' | 'TOOL' | 'CLOUD' | 'CONCEPT' | 'DOMAIN' | 'SOFT_SKILL';
  aliases: string[];
}[] = [
  { slug: 'python', name: 'Python', category: 'LANGUAGE', aliases: ['py', 'python3'] },
  { slug: 'java', name: 'Java', category: 'LANGUAGE', aliases: ['core java', 'java 17'] },
  { slug: 'cpp', name: 'C++', category: 'LANGUAGE', aliases: ['c++', 'cpp', 'c/c++'] },
  { slug: 'javascript', name: 'JavaScript', category: 'LANGUAGE', aliases: ['js', 'es6'] },
  { slug: 'typescript', name: 'TypeScript', category: 'LANGUAGE', aliases: ['ts'] },
  { slug: 'sql', name: 'SQL', category: 'LANGUAGE', aliases: ['ansi sql'] },
  { slug: 'react', name: 'React', category: 'FRAMEWORK', aliases: ['react.js', 'reactjs'] },
  { slug: 'nextjs', name: 'Next.js', category: 'FRAMEWORK', aliases: ['next', 'nextjs'] },
  { slug: 'nodejs', name: 'Node.js', category: 'FRAMEWORK', aliases: ['node', 'nodejs'] },
  { slug: 'spring-boot', name: 'Spring Boot', category: 'FRAMEWORK', aliases: ['spring'] },
  { slug: 'django', name: 'Django', category: 'FRAMEWORK', aliases: [] },
  { slug: 'pytorch', name: 'PyTorch', category: 'FRAMEWORK', aliases: ['torch'] },
  { slug: 'tensorflow', name: 'TensorFlow', category: 'FRAMEWORK', aliases: ['tf', 'keras'] },
  { slug: 'pandas', name: 'pandas', category: 'FRAMEWORK', aliases: [] },
  { slug: 'scikit-learn', name: 'scikit-learn', category: 'FRAMEWORK', aliases: ['sklearn'] },
  { slug: 'postgresql', name: 'PostgreSQL', category: 'DATABASE', aliases: ['postgres', 'psql'] },
  { slug: 'mysql', name: 'MySQL', category: 'DATABASE', aliases: [] },
  { slug: 'mongodb', name: 'MongoDB', category: 'DATABASE', aliases: ['mongo'] },
  { slug: 'redis', name: 'Redis', category: 'DATABASE', aliases: [] },
  { slug: 'git', name: 'Git', category: 'TOOL', aliases: ['github', 'version control'] },
  { slug: 'docker', name: 'Docker', category: 'TOOL', aliases: ['containers'] },
  { slug: 'kubernetes', name: 'Kubernetes', category: 'TOOL', aliases: ['k8s'] },
  { slug: 'linux', name: 'Linux', category: 'TOOL', aliases: ['unix', 'bash'] },
  { slug: 'aws', name: 'AWS', category: 'CLOUD', aliases: ['amazon web services', 'ec2', 's3'] },
  { slug: 'azure', name: 'Azure', category: 'CLOUD', aliases: ['microsoft azure'] },
  { slug: 'gcp', name: 'Google Cloud', category: 'CLOUD', aliases: ['gcp'] },
  {
    slug: 'dsa',
    name: 'Data structures & algorithms',
    category: 'CONCEPT',
    aliases: ['dsa', 'algorithms'],
  },
  {
    slug: 'oop',
    name: 'Object-oriented programming',
    category: 'CONCEPT',
    aliases: ['oops', 'oop'],
  },
  { slug: 'operating-systems', name: 'Operating systems', category: 'CONCEPT', aliases: ['os'] },
  { slug: 'dbms', name: 'DBMS', category: 'CONCEPT', aliases: ['database management'] },
  {
    slug: 'computer-networks',
    name: 'Computer networks',
    category: 'CONCEPT',
    aliases: ['networking', 'cn'],
  },
  { slug: 'system-design', name: 'System design', category: 'CONCEPT', aliases: ['hld', 'lld'] },
  { slug: 'rest-api', name: 'REST APIs', category: 'CONCEPT', aliases: ['rest', 'api design'] },
  { slug: 'machine-learning', name: 'Machine learning', category: 'DOMAIN', aliases: ['ml'] },
  {
    slug: 'deep-learning',
    name: 'Deep learning',
    category: 'DOMAIN',
    aliases: ['dl', 'neural networks'],
  },
  { slug: 'nlp', name: 'Natural language processing', category: 'DOMAIN', aliases: ['nlp'] },
  { slug: 'data-analysis', name: 'Data analysis', category: 'DOMAIN', aliases: ['analytics'] },
  { slug: 'communication', name: 'Communication', category: 'SOFT_SKILL', aliases: [] },
  { slug: 'ownership', name: 'Ownership', category: 'SOFT_SKILL', aliases: ['bias for action'] },
];

/** FR-061 names these explicitly: DSA, SQL, OOP, OS, DBMS, projects, behavioural. */
const TOPICS: readonly {
  slug: string;
  name: string;
  category:
    | 'DSA'
    | 'SQL'
    | 'OOP'
    | 'OPERATING_SYSTEMS'
    | 'DBMS'
    | 'COMPUTER_NETWORKS'
    | 'SYSTEM_DESIGN'
    | 'APTITUDE'
    | 'PROJECTS'
    | 'BEHAVIOURAL'
    | 'DOMAIN_SPECIFIC';
  sortOrder: number;
  skillSlug?: string;
}[] = [
  {
    slug: 'arrays-strings',
    name: 'Arrays & strings',
    category: 'DSA',
    sortOrder: 1,
    skillSlug: 'dsa',
  },
  { slug: 'hashing', name: 'Hashing', category: 'DSA', sortOrder: 2, skillSlug: 'dsa' },
  {
    slug: 'two-pointers',
    name: 'Two pointers & sliding window',
    category: 'DSA',
    sortOrder: 3,
    skillSlug: 'dsa',
  },
  { slug: 'linked-lists', name: 'Linked lists', category: 'DSA', sortOrder: 4, skillSlug: 'dsa' },
  {
    slug: 'stacks-queues',
    name: 'Stacks & queues',
    category: 'DSA',
    sortOrder: 5,
    skillSlug: 'dsa',
  },
  { slug: 'trees', name: 'Trees', category: 'DSA', sortOrder: 6, skillSlug: 'dsa' },
  { slug: 'graphs', name: 'Graphs', category: 'DSA', sortOrder: 7, skillSlug: 'dsa' },
  {
    slug: 'dynamic-programming',
    name: 'Dynamic programming',
    category: 'DSA',
    sortOrder: 8,
    skillSlug: 'dsa',
  },
  { slug: 'greedy', name: 'Greedy & intervals', category: 'DSA', sortOrder: 9, skillSlug: 'dsa' },
  {
    slug: 'binary-search',
    name: 'Binary search',
    category: 'DSA',
    sortOrder: 10,
    skillSlug: 'dsa',
  },
  {
    slug: 'sql-joins',
    name: 'Joins & subqueries',
    category: 'SQL',
    sortOrder: 1,
    skillSlug: 'sql',
  },
  {
    slug: 'sql-windows',
    name: 'Window functions',
    category: 'SQL',
    sortOrder: 2,
    skillSlug: 'sql',
  },
  {
    slug: 'sql-optimisation',
    name: 'Indexes & query plans',
    category: 'SQL',
    sortOrder: 3,
    skillSlug: 'sql',
  },
  {
    slug: 'oop-principles',
    name: 'Four pillars & SOLID',
    category: 'OOP',
    sortOrder: 1,
    skillSlug: 'oop',
  },
  {
    slug: 'oop-design-patterns',
    name: 'Design patterns',
    category: 'OOP',
    sortOrder: 2,
    skillSlug: 'oop',
  },
  {
    slug: 'os-processes',
    name: 'Processes & threads',
    category: 'OPERATING_SYSTEMS',
    sortOrder: 1,
    skillSlug: 'operating-systems',
  },
  {
    slug: 'os-memory',
    name: 'Memory management',
    category: 'OPERATING_SYSTEMS',
    sortOrder: 2,
    skillSlug: 'operating-systems',
  },
  {
    slug: 'os-concurrency',
    name: 'Deadlocks & synchronisation',
    category: 'OPERATING_SYSTEMS',
    sortOrder: 3,
    skillSlug: 'operating-systems',
  },
  {
    slug: 'dbms-normalisation',
    name: 'Normalisation',
    category: 'DBMS',
    sortOrder: 1,
    skillSlug: 'dbms',
  },
  {
    slug: 'dbms-transactions',
    name: 'Transactions & isolation',
    category: 'DBMS',
    sortOrder: 2,
    skillSlug: 'dbms',
  },
  {
    slug: 'cn-tcp-ip',
    name: 'TCP/IP & the layers',
    category: 'COMPUTER_NETWORKS',
    sortOrder: 1,
    skillSlug: 'computer-networks',
  },
  {
    slug: 'cn-http',
    name: 'HTTP, DNS & TLS',
    category: 'COMPUTER_NETWORKS',
    sortOrder: 2,
    skillSlug: 'computer-networks',
  },
  {
    slug: 'sd-fundamentals',
    name: 'Scaling, caching & queues',
    category: 'SYSTEM_DESIGN',
    sortOrder: 1,
    skillSlug: 'system-design',
  },
  {
    slug: 'sd-lld',
    name: 'Low-level design',
    category: 'SYSTEM_DESIGN',
    sortOrder: 2,
    skillSlug: 'system-design',
  },
  { slug: 'aptitude-quant', name: 'Quantitative aptitude', category: 'APTITUDE', sortOrder: 1 },
  { slug: 'aptitude-logical', name: 'Logical reasoning', category: 'APTITUDE', sortOrder: 2 },
  {
    slug: 'project-walkthrough',
    name: 'Explaining your projects',
    category: 'PROJECTS',
    sortOrder: 1,
  },
  { slug: 'project-tradeoffs', name: 'Defending your choices', category: 'PROJECTS', sortOrder: 2 },
  { slug: 'behavioural-stories', name: 'Situation stories', category: 'BEHAVIOURAL', sortOrder: 1 },
  { slug: 'behavioural-why-us', name: 'Why this company', category: 'BEHAVIOURAL', sortOrder: 2 },
  {
    slug: 'ml-fundamentals',
    name: 'ML fundamentals',
    category: 'DOMAIN_SPECIFIC',
    sortOrder: 1,
    skillSlug: 'machine-learning',
  },
];

/** UI 43 names these companies. Each is marked as demo. */
const COMPANIES: readonly {
  name: string;
  domain: string;
  industry: string;
  headquarters: string;
  sizeLabel: string;
  description: string;
}[] = [
  {
    name: 'Amazon',
    domain: 'amazon.com',
    industry: 'E-commerce & cloud',
    headquarters: 'Seattle, US',
    sizeLabel: '10,000+',
    description:
      'Retail, logistics and AWS. Campus hiring runs through an online assessment followed by technical and bar-raiser rounds.',
  },
  {
    name: 'Microsoft',
    domain: 'microsoft.com',
    industry: 'Software & cloud',
    headquarters: 'Redmond, US',
    sizeLabel: '10,000+',
    description:
      'Azure, Office and developer tools. Engineering interviews lean on data structures and design discussion.',
  },
  {
    name: 'Google',
    domain: 'google.com',
    industry: 'Software & advertising',
    headquarters: 'Mountain View, US',
    sizeLabel: '10,000+',
    description:
      'Search, Cloud and Android. Known for algorithm-heavy interviews and a structured hiring committee.',
  },
  {
    name: 'Epsilon',
    domain: 'epsilon.com',
    industry: 'Marketing technology',
    headquarters: 'Chicago, US',
    sizeLabel: '5,000+',
    description:
      'Data-driven marketing platforms. Campus roles cover backend engineering and data work.',
  },
  {
    name: 'ZS Associates',
    domain: 'zs.com',
    industry: 'Consulting & analytics',
    headquarters: 'Evanston, US',
    sizeLabel: '10,000+',
    description:
      'Analytics and strategy consulting for healthcare. Interviews mix case discussion with SQL and statistics.',
  },
  {
    name: 'Zomato',
    domain: 'zomato.com',
    industry: 'Consumer internet',
    headquarters: 'Gurugram, India',
    sizeLabel: '1,000-5,000',
    description:
      'Food delivery and restaurant discovery. Fast interview loops, product-minded engineering.',
  },
  {
    name: 'Razorpay',
    domain: 'razorpay.com',
    industry: 'Fintech',
    headquarters: 'Bengaluru, India',
    sizeLabel: '1,000-5,000',
    description: 'Payments infrastructure for Indian businesses. Backend-heavy internships.',
  },
  {
    name: 'Sarvam AI',
    domain: 'sarvam.ai',
    industry: 'AI research',
    headquarters: 'Bengaluru, India',
    sizeLabel: '50-200',
    description:
      'Foundation models for Indian languages. Research and applied ML internships; expects hands-on model work.',
  },
];

/** Opportunities, one per company. UI 43 asks for AI/ML internships among them. */
const OPPORTUNITIES: readonly {
  companyDomain: string;
  title: string;
  type: 'INTERNSHIP' | 'FULL_TIME' | 'INTERNSHIP_PLUS_PPO';
  workMode: 'ONSITE' | 'HYBRID' | 'REMOTE';
  location: string;
  stipendText?: string;
  ctcText?: string;
  description: string;
}[] = [
  {
    companyDomain: 'amazon.com',
    title: 'Software Development Engineer Intern',
    type: 'INTERNSHIP_PLUS_PPO',
    workMode: 'ONSITE',
    location: 'Bengaluru',
    stipendText: 'INR 1,10,000 / month',
    description:
      'Six-month internship on a service team, with a pre-placement offer on strong performance.',
  },
  {
    companyDomain: 'microsoft.com',
    title: 'Software Engineer (Campus)',
    type: 'FULL_TIME',
    workMode: 'HYBRID',
    location: 'Hyderabad',
    ctcText: 'INR 44 LPA',
    description: 'Full-time engineering role across Azure and developer platform teams.',
  },
  {
    companyDomain: 'google.com',
    title: 'Software Engineering Intern',
    type: 'INTERNSHIP',
    workMode: 'ONSITE',
    location: 'Bengaluru',
    stipendText: 'INR 1,50,000 / month',
    description: 'Summer internship with a defined project and a host engineer.',
  },
  {
    companyDomain: 'epsilon.com',
    title: 'Associate Software Engineer',
    type: 'FULL_TIME',
    workMode: 'HYBRID',
    location: 'Bengaluru',
    ctcText: 'INR 12 LPA',
    description: 'Backend engineering on marketing data pipelines. Java and SQL heavy.',
  },
  {
    companyDomain: 'zs.com',
    title: 'Decision Analytics Associate',
    type: 'FULL_TIME',
    workMode: 'HYBRID',
    location: 'Pune',
    ctcText: 'INR 13.5 LPA',
    description:
      'Analytics consulting for pharmaceutical clients. SQL, Python and client communication.',
  },
  {
    companyDomain: 'zomato.com',
    title: 'Backend Engineering Intern',
    type: 'INTERNSHIP',
    workMode: 'ONSITE',
    location: 'Gurugram',
    stipendText: 'INR 60,000 / month',
    description: 'Work on ordering and discovery services. Go and PostgreSQL.',
  },
  {
    companyDomain: 'razorpay.com',
    title: 'SDE Intern - Payments',
    type: 'INTERNSHIP_PLUS_PPO',
    workMode: 'HYBRID',
    location: 'Bengaluru',
    stipendText: 'INR 80,000 / month',
    description: 'Payments reliability and reconciliation. Expects solid DSA and systems basics.',
  },
  {
    companyDomain: 'sarvam.ai',
    title: 'AI/ML Research Intern',
    type: 'INTERNSHIP',
    workMode: 'ONSITE',
    location: 'Bengaluru',
    stipendText: 'INR 75,000 / month',
    description:
      'Applied work on multilingual speech and language models. PyTorch, evaluation design, and a paper-reading habit.',
  },
];

async function main(): Promise<void> {
  console.log('Seeding ColdPrep demo data...');

  // --- catalogues ---------------------------------------------------------
  for (const skill of SKILLS) {
    await prisma.skill.upsert({
      where: { slug: skill.slug },
      create: skill,
      update: { name: skill.name, category: skill.category, aliases: skill.aliases },
    });
  }
  console.log(`  ${SKILLS.length} skills in the catalogue`);

  const skillIdBySlug = new Map(
    (await prisma.skill.findMany({ select: { id: true, slug: true } })).map((s) => [s.slug, s.id]),
  );

  for (const topic of TOPICS) {
    const skillId = topic.skillSlug ? (skillIdBySlug.get(topic.skillSlug) ?? null) : null;
    await prisma.topic.upsert({
      where: { slug: topic.slug },
      create: {
        slug: topic.slug,
        name: topic.name,
        category: topic.category,
        sortOrder: topic.sortOrder,
        skillId,
      },
      update: { name: topic.name, category: topic.category, sortOrder: topic.sortOrder, skillId },
    });
  }
  console.log(`  ${TOPICS.length} preparation topics`);

  // --- the demo student ---------------------------------------------------
  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    create: {
      email: DEMO_EMAIL,
      name: 'Demo Student',
      emailVerified: true,
      profile: {
        create: {
          college: 'Sample Institute of Technology',
          degree: 'B.Tech',
          branch: 'Computer Science & Engineering',
          graduationYear: new Date().getFullYear() + 1,
          cgpa: '8.42',
          cgpaScale: '10',
          targetEmployment: 'BOTH',
          preferredLocations: ['Bengaluru', 'Hyderabad', 'Remote'],
          headline: 'Final-year CSE student building backend systems and ML tooling',
          onboardingStep: 1,
        },
      },
    },
    update: { name: 'Demo Student' },
    include: { profile: true },
  });
  console.log(`  demo user ${user.email}`);

  // --- FR-050: the default weekly board -----------------------------------
  const board = await prisma.board.upsert({
    where: { id: `${user.id}-default-board` },
    create: { id: `${user.id}-default-board`, userId: user.id, name: 'This week', isDefault: true },
    update: {},
  });

  const columns = ['Backlog', 'This Week', 'Today', 'In Progress', 'Done'];
  for (const [index, name] of columns.entries()) {
    await prisma.boardColumn.upsert({
      where: { boardId_name: { boardId: board.id, name } },
      create: {
        boardId: board.id,
        name,
        sortOrder: index,
        isDoneColumn: name === 'Done',
        isTodayColumn: name === 'Today',
      },
      update: { sortOrder: index, isDoneColumn: name === 'Done', isTodayColumn: name === 'Today' },
    });
  }
  console.log(`  board "${board.name}" with ${columns.length} columns`);

  // --- UI 43: demo companies and opportunities ----------------------------
  for (const company of COMPANIES) {
    await prisma.company.upsert({
      where: { userId_domain: { userId: user.id, domain: company.domain } },
      create: {
        userId: user.id,
        name: company.name,
        domain: company.domain,
        websiteUrl: `https://${company.domain}`,
        industry: company.industry,
        headquarters: company.headquarters,
        sizeLabel: company.sizeLabel,
        description: company.description,
        source: 'USER_ENTERED',
        confidence: 'CONFIRMED',
        isDemo: true,
      },
      update: { description: company.description, isDemo: true },
    });
  }
  console.log(`  ${COMPANIES.length} demo companies`);

  const companyIdByDomain = new Map(
    (
      await prisma.company.findMany({
        where: { userId: user.id },
        select: { id: true, domain: true },
      })
    ).map((c) => [c.domain, c.id]),
  );

  for (const opportunity of OPPORTUNITIES) {
    const companyId = companyIdByDomain.get(opportunity.companyDomain);
    if (!companyId) continue;

    await prisma.opportunity.upsert({
      where: {
        userId_companyId_title_type: {
          userId: user.id,
          companyId,
          title: opportunity.title,
          type: opportunity.type,
        },
      },
      create: {
        userId: user.id,
        companyId,
        title: opportunity.title,
        type: opportunity.type,
        workMode: opportunity.workMode,
        location: opportunity.location,
        description: opportunity.description,
        stipendText: opportunity.stipendText ?? null,
        ctcText: opportunity.ctcText ?? null,
        status: 'OPEN',
        source: 'USER_ENTERED',
        confidence: 'CONFIRMED',
        isDemo: true,
      },
      update: { description: opportunity.description, isDemo: true },
    });
  }
  console.log(`  ${OPPORTUNITIES.length} demo opportunities`);

  // --- step 3.1: sourced company intelligence ------------------------------
  await seedIntelligence(prisma, user.id, companyIdByDomain);

  // --- step 1.2: the demo student's profile ---------------------------------
  // Projects carry real-looking metrics, and skills link to them as evidence
  // (FR-003) — except two, left unsupported on purpose so the "nothing backing
  // this up yet" state has something to show.
  const projectSeeds = [
    {
      name: 'Campus ticket router',
      description:
        'Routes helpdesk tickets to the right team using keyword rules and a small classifier.',
      stack: ['Python', 'PostgreSQL', 'scikit-learn'],
      metrics: [
        'Cut average triage time from 3 hours to 25 minutes',
        'Handled about 400 tickets a week',
      ],
    },
    {
      name: 'Placement tracker API',
      description:
        'REST API for tracking applications and interview rounds, with role-based access.',
      stack: ['Node.js', 'TypeScript', 'PostgreSQL', 'Docker'],
      metrics: ['Covered by 60 integration tests'],
    },
    {
      name: 'Hindi-English sentiment baseline',
      description:
        'Fine-tuned a small transformer on code-mixed social posts for a course project.',
      stack: ['Python', 'PyTorch'],
      metrics: [],
    },
  ];

  const projectIdByName = new Map<string, string>();
  for (const seed of projectSeeds) {
    const existing = await prisma.project.findFirst({
      where: { userId: user.id, name: seed.name },
    });
    const row =
      existing ??
      (await prisma.project.create({ data: { userId: user.id, ...seed, isHighlighted: true } }));
    projectIdByName.set(seed.name, row.id);
  }

  if ((await prisma.experience.count({ where: { userId: user.id } })) === 0) {
    await prisma.experience.create({
      data: {
        userId: user.id,
        organization: 'Sample Labs (demo)',
        role: 'Software Engineering Intern',
        location: 'Bengaluru',
        description:
          'Built internal reporting tooling and fixed performance issues in a Django service.',
        startDate: new Date('2026-05-15'),
        endDate: new Date('2026-07-31'),
      },
    });
  }

  if ((await prisma.education.count({ where: { userId: user.id } })) === 0) {
    await prisma.education.create({
      data: {
        userId: user.id,
        institution: 'Sample Institute of Technology',
        degree: 'B.Tech',
        branch: 'Computer Science & Engineering',
        score: '8.42 CGPA',
        isCurrent: true,
      },
    });
  }

  for (const role of [
    { title: 'Backend engineering intern', category: 'SOFTWARE' as const },
    { title: 'AI/ML research intern', category: 'AI_ML' as const },
    { title: 'Data analyst', category: 'DATA' as const },
  ]) {
    const exists = await prisma.targetRole.findFirst({
      where: { userId: user.id, title: role.title },
    });
    if (!exists) await prisma.targetRole.create({ data: { userId: user.id, ...role } });
  }

  const skillSeeds: {
    slug: string;
    level: 'AWARE' | 'FAMILIAR' | 'PROFICIENT' | 'ADVANCED';
    projects: string[];
  }[] = [
    {
      slug: 'python',
      level: 'PROFICIENT',
      projects: ['Campus ticket router', 'Hindi-English sentiment baseline'],
    },
    {
      slug: 'postgresql',
      level: 'PROFICIENT',
      projects: ['Campus ticket router', 'Placement tracker API'],
    },
    { slug: 'typescript', level: 'FAMILIAR', projects: ['Placement tracker API'] },
    { slug: 'pytorch', level: 'FAMILIAR', projects: ['Hindi-English sentiment baseline'] },
    { slug: 'docker', level: 'FAMILIAR', projects: ['Placement tracker API'] },
    { slug: 'sql', level: 'PROFICIENT', projects: [] },
    { slug: 'dsa', level: 'PROFICIENT', projects: [] },
    { slug: 'kubernetes', level: 'AWARE', projects: [] },
  ];

  for (const seed of skillSeeds) {
    const skillId = skillIdBySlug.get(seed.slug);
    if (!skillId) continue;
    const row = await prisma.studentSkill.upsert({
      where: { userId_skillId: { userId: user.id, skillId } },
      create: { userId: user.id, skillId, proficiency: seed.level },
      update: { proficiency: seed.level },
    });
    for (const name of seed.projects) {
      const projectId = projectIdByName.get(name);
      if (!projectId) continue;
      await prisma.skillEvidence.upsert({
        where: { studentSkillId_projectId: { studentSkillId: row.id, projectId } },
        create: { studentSkillId: row.id, projectId },
        update: {},
      });
    }
  }

  if ((await prisma.profileChange.count({ where: { userId: user.id } })) === 0) {
    await prisma.profileChange.createMany({
      data: [
        { userId: user.id, entityType: 'profile', summary: 'Updated college, degree, branch' },
        { userId: user.id, entityType: 'project', summary: 'Added project: Campus ticket router' },
        { userId: user.id, entityType: 'skill', summary: 'Added skill: Python' },
      ],
    });
  }
  console.log('  demo profile: 3 projects, 1 experience, 8 skills, 3 target roles');

  // --- step 3.2: how the demo profile fits the demo roles -------------------
  await seedFit(prisma, user.id);

  // --- step 3.3: a draft email to a demo contact -----------------------------
  await seedOutreach(prisma, user.id);

  // --- step 1.3: applications and their event timelines ---------------------
  // A spread of stages across both channels, so the CRM table, the pipeline
  // board and the funnel all have something realistic to show. Each application
  // gets a real event per step, because the timeline is the record (NFR-015).
  const STAGE_PATH = [
    'DISCOVERED',
    'SAVED',
    'APPLIED',
    'ACKNOWLEDGED',
    'OA_PPT',
    'TECHNICAL_INTERVIEW',
    'HR_INTERVIEW',
    'OFFER',
  ] as const;
  type SeedStage = (typeof STAGE_PATH)[number] | 'REJECTED' | 'WITHDRAWN' | 'CONTACTED';

  const applicationSeeds: {
    domain: string;
    channel: 'ON_CAMPUS' | 'OFF_CAMPUS';
    stage: SeedStage;
    daysAgo: number;
  }[] = [
    { domain: 'amazon.com', channel: 'ON_CAMPUS', stage: 'TECHNICAL_INTERVIEW', daysAgo: 21 },
    { domain: 'microsoft.com', channel: 'ON_CAMPUS', stage: 'OA_PPT', daysAgo: 12 },
    { domain: 'google.com', channel: 'OFF_CAMPUS', stage: 'APPLIED', daysAgo: 9 },
    { domain: 'epsilon.com', channel: 'ON_CAMPUS', stage: 'OFFER', daysAgo: 30 },
    { domain: 'zs.com', channel: 'ON_CAMPUS', stage: 'REJECTED', daysAgo: 18 },
    { domain: 'zomato.com', channel: 'OFF_CAMPUS', stage: 'CONTACTED', daysAgo: 6 },
    { domain: 'razorpay.com', channel: 'OFF_CAMPUS', stage: 'SAVED', daysAgo: 3 },
    { domain: 'sarvam.ai', channel: 'OFF_CAMPUS', stage: 'DISCOVERED', daysAgo: 1 },
  ];

  const DAY = 24 * 60 * 60 * 1000;
  let seededApplications = 0;
  for (const seed of applicationSeeds) {
    const companyId = companyIdByDomain.get(seed.domain);
    if (!companyId) continue;
    const opportunity = await prisma.opportunity.findFirst({
      where: { userId: user.id, companyId },
    });
    if (!opportunity) continue;
    if (
      await prisma.application.findFirst({
        where: { userId: user.id, opportunityId: opportunity.id },
      })
    )
      continue;

    const started = Date.now() - seed.daysAgo * DAY;
    // The path the application actually took, ending at its current stage.
    const reached: SeedStage[] =
      seed.stage === 'REJECTED'
        ? ['DISCOVERED', 'APPLIED', 'OA_PPT', 'REJECTED']
        : seed.stage === 'CONTACTED'
          ? ['DISCOVERED', 'CONTACTED']
          : (STAGE_PATH.slice(
              0,
              STAGE_PATH.indexOf(seed.stage as (typeof STAGE_PATH)[number]) + 1,
            ) as SeedStage[]);

    const outcome =
      seed.stage === 'OFFER'
        ? 'OFFER'
        : seed.stage === 'REJECTED'
          ? 'REJECTED'
          : seed.stage === 'DISCOVERED' || seed.stage === 'SAVED'
            ? 'PENDING'
            : 'IN_PROGRESS';
    const application = await prisma.application.create({
      data: {
        userId: user.id,
        opportunityId: opportunity.id,
        channel: seed.channel,
        stage: seed.stage,
        outcome,
        isDemo: true,
        lastActivityAt: new Date(Date.now() - Math.max(1, seed.daysAgo - reached.length) * DAY),
        appliedAt:
          reached.includes('APPLIED') || reached.includes('CONTACTED')
            ? new Date(started + 2 * DAY)
            : null,
      },
    });

    const step = (seed.daysAgo * DAY) / (reached.length + 1);
    for (const [i, stage] of reached.entries()) {
      await prisma.applicationEvent.create({
        data: {
          userId: user.id,
          applicationId: application.id,
          type: i === 0 ? 'CREATED' : 'STAGE_CHANGED',
          fromStage: i === 0 ? null : reached[i - 1],
          toStage: stage,
          summary:
            i === 0
              ? 'Added to your pipeline'
              : `Moved to ${stage.toLowerCase().replace(/_/g, ' ')}`,
          occurredAt: new Date(started + step * i),
        },
      });
    }
    seededApplications += 1;
  }
  console.log(`  ${seededApplications} demo applications with timelines`);

  // --- step 1.4: upcoming events and tasks for the dashboard -----------------
  // Relative to now, so the demo always has a believable "Today / Tomorrow / in
  // two days" no matter when it is seeded. Colours follow UI 23: PPT blue, OA
  // purple, interview orange.
  const HOUR = 60 * 60 * 1000;
  const eventSeeds: {
    domain: string;
    title: string;
    category: 'PPT' | 'ONLINE_ASSESSMENT' | 'INTERVIEW';
    inHours: number;
  }[] = [
    { domain: 'amazon.com', title: 'Technical interview', category: 'INTERVIEW', inHours: 50 },
    { domain: 'microsoft.com', title: 'Pre-placement talk', category: 'PPT', inHours: 100 },
  ];

  let seededEvents = 0;
  for (const seed of eventSeeds) {
    const companyId = companyIdByDomain.get(seed.domain);
    const opportunity = companyId
      ? await prisma.opportunity.findFirst({
          where: { userId: user.id, companyId },
          include: { applications: true },
        })
      : null;
    const exists = await prisma.calendarEvent.findFirst({
      where: {
        userId: user.id,
        title: seed.title,
        applicationId: opportunity?.applications[0]?.id ?? null,
        isDemo: true,
      },
    });
    if (exists) continue;
    await prisma.calendarEvent.create({
      data: {
        userId: user.id,
        title: seed.title,
        category: seed.category,
        startsAt: new Date(Date.now() + seed.inHours * HOUR),
        applicationId: opportunity?.applications[0]?.id ?? null,
        isDemo: true,
      },
    });
    seededEvents += 1;
  }

  const taskSeeds = [
    {
      title: 'Solve 2 binary search problems',
      category: 'PREPARATION' as const,
      priority: 'MUST_DO' as const,
      estimateMinutes: 45,
    },
    {
      title: 'Revise SQL joins',
      category: 'PREPARATION' as const,
      priority: 'SHOULD_DO' as const,
      estimateMinutes: 30,
    },
    {
      title: 'Send 3 targeted outreach emails',
      category: 'OUTREACH' as const,
      priority: 'SHOULD_DO' as const,
      estimateMinutes: 20,
    },
  ];
  let seededTasks = 0;
  for (const task of taskSeeds) {
    if (await prisma.task.findFirst({ where: { userId: user.id, title: task.title } })) continue;
    await prisma.task.create({ data: { userId: user.id, ...task, isDemo: true } });
    seededTasks += 1;
  }
  console.log(`  ${seededEvents} demo events, ${seededTasks} demo tasks`);

  // --- step 2.1: campus drives ------------------------------------------------
  // Drives for the companies already visiting in the demo season, plus four new
  // ones, so the table shows every state: eligible, not eligible (naming the rule
  // that failed), needs-your-check, a drive mid-process and one that ended in an
  // offer. Rules and stage results are consistent with each application's own
  // timeline, which is what the funnel counts from.
  type SeedOutcome = 'PENDING' | 'CLEARED' | 'NOT_CLEARED';
  type SeedRule =
    | { type: 'MIN_CGPA'; min: number }
    | { type: 'ALLOWED_BRANCHES'; branches: string[] }
    | { type: 'GRADUATION_YEAR'; years: number[] }
    | { type: 'MAX_ACTIVE_BACKLOGS'; max: number }
    | { type: 'CUSTOM'; description: string };
  interface DriveSeed {
    domain: string;
    role: string;
    /** Set for the companies that are new to the demo; existing ones already have a role. */
    create?: {
      name: string;
      industry: string;
      headquarters: string;
      stage: 'DISCOVERED' | 'APPLIED' | 'OA_PPT';
      type: 'FULL_TIME' | 'INTERNSHIP_PLUS_PPO';
      ctcText: string;
    };
    driveDaysFromNow: number;
    registered: boolean;
    rules: SeedRule[];
    stages: [SeedOutcome, SeedOutcome, SeedOutcome, SeedOutcome];
    events: {
      title: string;
      type: 'PPT' | 'ONLINE_ASSESSMENT' | 'TECHNICAL_INTERVIEW' | 'HR_INTERVIEW';
      inHours: number;
      attended?: boolean;
      /** The dashboard's existing calendar row for this event, if there is one. */
      calendarTitle?: string;
    }[];
  }

  const nextGradYear = new Date().getFullYear() + 1;
  const commonRules: SeedRule[] = [
    { type: 'ALLOWED_BRANCHES', branches: ['CSE', 'IT', 'ECE'] },
    { type: 'GRADUATION_YEAR', years: [nextGradYear] },
    { type: 'MAX_ACTIVE_BACKLOGS', max: 0 },
  ];

  const driveSeeds: DriveSeed[] = [
    {
      domain: 'amazon.com',
      role: 'Software Development Engineer Intern',
      driveDaysFromNow: -21,
      registered: true,
      rules: [{ type: 'MIN_CGPA', min: 7.5 }, ...commonRules],
      stages: ['CLEARED', 'CLEARED', 'PENDING', 'PENDING'],
      events: [
        { title: 'Pre-placement talk', type: 'PPT', inHours: -21 * 24, attended: true },
        {
          title: 'Online assessment',
          type: 'ONLINE_ASSESSMENT',
          inHours: -14 * 24,
          attended: true,
        },
        {
          title: 'Technical interview',
          type: 'TECHNICAL_INTERVIEW',
          inHours: 50,
          calendarTitle: 'Technical interview',
        },
      ],
    },
    {
      domain: 'microsoft.com',
      role: 'Software Engineer (Campus)',
      driveDaysFromNow: 4,
      registered: true,
      rules: [{ type: 'MIN_CGPA', min: 8 }, ...commonRules],
      stages: ['PENDING', 'PENDING', 'PENDING', 'PENDING'],
      events: [
        {
          title: 'Pre-placement talk',
          type: 'PPT',
          inHours: 100,
          calendarTitle: 'Pre-placement talk',
        },
      ],
    },
    {
      domain: 'epsilon.com',
      role: 'Associate Software Engineer',
      driveDaysFromNow: -30,
      registered: true,
      rules: [{ type: 'MIN_CGPA', min: 7 }, ...commonRules],
      stages: ['CLEARED', 'CLEARED', 'CLEARED', 'CLEARED'],
      events: [
        { title: 'Pre-placement talk', type: 'PPT', inHours: -30 * 24, attended: true },
        {
          title: 'Online assessment',
          type: 'ONLINE_ASSESSMENT',
          inHours: -26 * 24,
          attended: true,
        },
        {
          title: 'Technical interview',
          type: 'TECHNICAL_INTERVIEW',
          inHours: -22 * 24,
          attended: true,
        },
        { title: 'HR interview', type: 'HR_INTERVIEW', inHours: -20 * 24, attended: true },
      ],
    },
    {
      domain: 'zs.com',
      role: 'Decision Analytics Associate',
      driveDaysFromNow: -18,
      registered: true,
      rules: [{ type: 'MIN_CGPA', min: 7.5 }, ...commonRules],
      stages: ['CLEARED', 'CLEARED', 'NOT_CLEARED', 'PENDING'],
      events: [
        { title: 'Pre-placement talk', type: 'PPT', inHours: -18 * 24, attended: true },
        {
          title: 'Online assessment',
          type: 'ONLINE_ASSESSMENT',
          inHours: -15 * 24,
          attended: true,
        },
        {
          title: 'Technical interview',
          type: 'TECHNICAL_INTERVIEW',
          inHours: -12 * 24,
          attended: true,
        },
      ],
    },
    {
      domain: 'infosys.com',
      role: 'Systems Engineer',
      create: {
        name: 'Infosys',
        industry: 'IT services',
        headquarters: 'Bengaluru, India',
        stage: 'APPLIED',
        type: 'FULL_TIME',
        ctcText: 'INR 6.5 LPA',
      },
      driveDaysFromNow: 0,
      registered: true,
      rules: [
        { type: 'MIN_CGPA', min: 6.5 },
        { type: 'MAX_ACTIVE_BACKLOGS', max: 0 },
      ],
      stages: ['PENDING', 'PENDING', 'PENDING', 'PENDING'],
      events: [
        {
          title: 'Online assessment',
          type: 'ONLINE_ASSESSMENT',
          inHours: 5,
        },
      ],
    },
    {
      domain: 'accenture.com',
      role: 'Advanced Application Engineer',
      create: {
        name: 'Accenture',
        industry: 'Consulting & technology',
        headquarters: 'Dublin, Ireland',
        stage: 'OA_PPT',
        type: 'FULL_TIME',
        ctcText: 'INR 4.6 LPA',
      },
      driveDaysFromNow: -6,
      registered: true,
      rules: [{ type: 'MIN_CGPA', min: 6 }, ...commonRules],
      stages: ['CLEARED', 'CLEARED', 'PENDING', 'PENDING'],
      events: [
        { title: 'Pre-placement talk', type: 'PPT', inHours: -6 * 24, attended: true },
        { title: 'Online assessment', type: 'ONLINE_ASSESSMENT', inHours: -4 * 24, attended: true },
        {
          title: 'Technical interview',
          type: 'TECHNICAL_INTERVIEW',
          inHours: 28,
        },
      ],
    },
    {
      // The demo student has a CGPA of 8.42, so this one fails on the CGPA rule.
      domain: 'deloitte.com',
      role: 'Analyst, Technology',
      create: {
        name: 'Deloitte',
        industry: 'Consulting',
        headquarters: 'London, UK',
        stage: 'DISCOVERED',
        type: 'FULL_TIME',
        ctcText: 'INR 8 LPA',
      },
      driveDaysFromNow: 8,
      registered: false,
      rules: [{ type: 'MIN_CGPA', min: 8.75 }, ...commonRules],
      stages: ['PENDING', 'PENDING', 'PENDING', 'PENDING'],
      events: [{ title: 'Pre-placement talk', type: 'PPT', inHours: 8 * 24 }],
    },
    {
      // A rule only the student can answer, so the verdict is "Needs your check".
      domain: 'wipro.com',
      role: 'Project Engineer',
      create: {
        name: 'Wipro',
        industry: 'IT services',
        headquarters: 'Bengaluru, India',
        stage: 'DISCOVERED',
        type: 'FULL_TIME',
        ctcText: 'INR 4 LPA',
      },
      driveDaysFromNow: 6,
      registered: false,
      rules: [
        { type: 'MIN_CGPA', min: 6 },
        { type: 'CUSTOM', description: 'Must hold a valid passport' },
      ],
      stages: ['PENDING', 'PENDING', 'PENDING', 'PENDING'],
      events: [{ title: 'Pre-placement talk', type: 'PPT', inHours: 6 * 24 }],
    },
  ];

  const STAGE_KINDS = ['PPT', 'ONLINE_ASSESSMENT', 'TECHNICAL_INTERVIEW', 'HR_INTERVIEW'] as const;
  const STAGE_NAMES = ['PPT', 'Online assessment', 'Technical interview', 'HR interview'];
  const CALENDAR_CATEGORY = {
    PPT: 'PPT',
    ONLINE_ASSESSMENT: 'ONLINE_ASSESSMENT',
    TECHNICAL_INTERVIEW: 'INTERVIEW',
    HR_INTERVIEW: 'INTERVIEW',
  } as const;

  // The 1.4 dashboard events for Epsilon (already at the offer) and ZS (already
  // rejected) described rounds that cannot still be ahead of them. They now
  // belong to the companies whose drives are really at those rounds.
  await prisma.calendarEvent.deleteMany({
    where: {
      userId: user.id,
      isDemo: true,
      campusEventId: null,
      application: { opportunity: { company: { domain: { in: ['epsilon.com', 'zs.com'] } } } },
    },
  });

  let seededDrives = 0;
  for (const seed of driveSeeds) {
    if (seed.create) {
      const company = await prisma.company.upsert({
        where: { userId_domain: { userId: user.id, domain: seed.domain } },
        create: {
          userId: user.id,
          name: seed.create.name,
          domain: seed.domain,
          industry: seed.create.industry,
          headquarters: seed.create.headquarters,
          source: 'USER_ENTERED',
          confidence: 'CONFIRMED',
          isDemo: true,
        },
        update: {},
      });
      companyIdByDomain.set(seed.domain, company.id);
    }
    const companyId = companyIdByDomain.get(seed.domain);
    if (!companyId) continue;

    const opportunity = seed.create
      ? await prisma.opportunity.upsert({
          where: {
            userId_companyId_title_type: {
              userId: user.id,
              companyId,
              title: seed.role,
              type: seed.create.type,
            },
          },
          create: {
            userId: user.id,
            companyId,
            title: seed.role,
            type: seed.create.type,
            status: 'OPEN',
            ctcText: seed.create.ctcText,
            source: 'CAMPUS_NOTICE',
            confidence: 'CONFIRMED',
            isDemo: true,
          },
          update: {},
        })
      : await prisma.opportunity.findFirst({ where: { userId: user.id, companyId } });
    if (!opportunity) continue;

    if (await prisma.campusDrive.findUnique({ where: { opportunityId: opportunity.id } })) continue;

    // New companies need an on-campus application with a timeline of their own.
    let application = await prisma.application.findFirst({
      where: { userId: user.id, opportunityId: opportunity.id },
    });
    if (!application && seed.create) {
      const route =
        seed.create.stage === 'DISCOVERED'
          ? (['DISCOVERED'] as const)
          : seed.create.stage === 'APPLIED'
            ? (['DISCOVERED', 'APPLIED'] as const)
            : (['DISCOVERED', 'APPLIED', 'OA_PPT'] as const);
      application = await prisma.application.create({
        data: {
          userId: user.id,
          opportunityId: opportunity.id,
          channel: 'ON_CAMPUS',
          stage: seed.create.stage,
          outcome: seed.create.stage === 'DISCOVERED' ? 'PENDING' : 'IN_PROGRESS',
          isDemo: true,
          appliedAt: route.length > 1 ? new Date(Date.now() - 5 * DAY) : null,
        },
      });
      for (const [i, stage] of route.entries()) {
        await prisma.applicationEvent.create({
          data: {
            userId: user.id,
            applicationId: application.id,
            type: i === 0 ? 'CREATED' : 'STAGE_CHANGED',
            fromStage: i === 0 ? null : route[i - 1],
            toStage: stage,
            summary:
              i === 0 ? 'Campus drive added' : `Moved to ${stage.toLowerCase().replace(/_/g, ' ')}`,
            occurredAt: new Date(Date.now() - (route.length - i) * DAY),
          },
        });
      }
    }

    const rules = seed.rules.map((rule, index) => {
      const config =
        rule.type === 'MIN_CGPA'
          ? { min: rule.min, scale: 10 }
          : rule.type === 'ALLOWED_BRANCHES'
            ? { branches: rule.branches }
            : rule.type === 'GRADUATION_YEAR'
              ? { years: rule.years }
              : rule.type === 'MAX_ACTIVE_BACKLOGS'
                ? { max: rule.max }
                : { description: rule.description, confirmed: false };
      return { type: rule.type, config, label: describeRule(rule.type, config), sortOrder: index };
    });

    const drive = await prisma.campusDrive.create({
      data: {
        userId: user.id,
        companyId,
        opportunityId: opportunity.id,
        driveDate: new Date(Date.now() + seed.driveDaysFromNow * DAY),
        compensationText: opportunity.ctcText ?? opportunity.stipendText ?? null,
        locationText: 'Placement hall, main block',
        isRegistered: seed.registered,
        registeredAt: seed.registered ? new Date(Date.now() - 20 * DAY) : null,
        attendance: seed.registered ? 'REGISTERED' : 'NOT_APPLICABLE',
        isDemo: true,
        eligibilityRules: { create: rules },
        processStages: {
          create: STAGE_KINDS.map((kind, index) => ({
            kind,
            name: STAGE_NAMES[index] as string,
            sortOrder: index,
            outcome: seed.stages[index] as SeedOutcome,
            resultAt:
              seed.stages[index] === 'PENDING' ? null : new Date(Date.now() - (5 - index) * DAY),
          })),
        },
      },
    });

    for (const event of seed.events) {
      const startsAt = new Date(Date.now() + event.inHours * HOUR);
      const campusEvent = await prisma.campusEvent.create({
        data: {
          userId: user.id,
          campusDriveId: drive.id,
          applicationId: application?.id ?? null,
          type: event.type,
          title: event.title,
          startsAt,
          location: 'Placement hall, main block',
          attendance: event.attended ? 'ATTENDED' : 'REGISTERED',
          isDemo: true,
        },
      });
      // Reuse the dashboard's calendar row for this event, or make one, so the
      // calendar and the campus screen describe the same thing.
      const calendar = event.calendarTitle
        ? await prisma.calendarEvent.findFirst({
            where: {
              userId: user.id,
              isDemo: true,
              title: event.calendarTitle,
              applicationId: application?.id ?? null,
              campusEventId: null,
            },
          })
        : null;
      if (calendar) {
        await prisma.calendarEvent.update({
          where: { id: calendar.id },
          data: { campusEventId: campusEvent.id },
        });
      } else {
        await prisma.calendarEvent.create({
          data: {
            userId: user.id,
            campusEventId: campusEvent.id,
            applicationId: application?.id ?? null,
            title: event.title,
            category: CALENDAR_CATEGORY[event.type],
            startsAt,
            isDemo: true,
          },
        });
      }
    }
    seededDrives += 1;
  }

  console.log(`  ${seededDrives} demo campus drives`);

  // --- step 2.2: reminders and a notification ---------------------------------
  // Every upcoming demo event gets the default reminders (1 hour and 1 day before,
  // those still ahead), which is what a student's own events get. One notification
  // is seeded so the bell is not empty on a first look; it is a normal unread one.
  const upcomingDemoEvents = await prisma.calendarEvent.findMany({
    where: { userId: user.id, isDemo: true, startsAt: { gt: new Date() } },
    include: { reminders: { select: { id: true } } },
  });
  let seededReminders = 0;
  for (const event of upcomingDemoEvents) {
    if (event.reminders.length > 0) continue;
    for (const planned of planReminders(event.startsAt, DEFAULT_REMINDER_OFFSETS)) {
      await prisma.reminder.create({
        data: {
          userId: user.id,
          calendarEventId: event.id,
          remindAt: planned.remindAt,
          offsetMinutes: planned.offsetMinutes,
        },
      });
      seededReminders += 1;
    }
  }
  if ((await prisma.notification.count({ where: { userId: user.id } })) === 0) {
    await prisma.notification.create({
      data: {
        userId: user.id,
        title: 'Infosys online assessment',
        body: 'Starts today. Log in 10 minutes early to check your connection.',
        href: '/calendar',
        category: 'ONLINE_ASSESSMENT',
      },
    });
  }
  console.log(`  ${seededReminders} demo reminders`);

  // --- step 2.3: tasks on the board ---------------------------------------------
  // Spread across the columns so the board, Today and the dashboard all have
  // something real to show: due today, overdue, in progress, and a few finished
  // over the last fortnight (which is also what the analytics study-time chart
  // draws from).
  const columnByName = new Map(
    (await prisma.boardColumn.findMany({ where: { boardId: board.id } })).map((c) => [
      c.name,
      c.id,
    ]),
  );
  const dsaLabel = await prisma.taskLabel.upsert({
    where: { userId_name: { userId: user.id, name: 'dsa' } },
    create: { userId: user.id, name: 'dsa', tone: 'progress' },
    update: {},
  });
  const behavioralLabel = await prisma.taskLabel.upsert({
    where: { userId_name: { userId: user.id, name: 'behavioral' } },
    create: { userId: user.id, name: 'behavioral', tone: 'interview' },
    update: {},
  });
  const topics = await prisma.topic.findMany({ orderBy: { sortOrder: 'asc' }, take: 6 });
  const endOfToday = new Date(Date.now() + 3 * HOUR);
  const daysFromNow = (n: number) => new Date(Date.now() + n * DAY);

  const boardTaskSeeds: {
    title: string;
    column: string;
    category:
      'PREPARATION' | 'APPLICATION' | 'OUTREACH' | 'FOLLOW_UP' | 'ADMIN' | 'INTERVIEW' | 'OTHER';
    priority: 'MUST_DO' | 'SHOULD_DO' | 'IF_TIME';
    estimateMinutes: number;
    dueAt?: Date;
    domain?: string;
    labels?: string[];
    doneDaysAgo?: number;
  }[] = [
    {
      title: 'Solve 2 binary search problems',
      column: 'Today',
      category: 'PREPARATION',
      priority: 'MUST_DO',
      estimateMinutes: 45,
      dueAt: endOfToday,
      labels: [dsaLabel.id],
    },
    {
      title: 'Revise SQL joins',
      column: 'Today',
      category: 'PREPARATION',
      priority: 'SHOULD_DO',
      estimateMinutes: 30,
      dueAt: endOfToday,
    },
    {
      title: 'Send 3 targeted outreach emails',
      column: 'Today',
      category: 'OUTREACH',
      priority: 'SHOULD_DO',
      estimateMinutes: 20,
      dueAt: endOfToday,
    },
    {
      title: 'Prepare Amazon LP answers',
      column: 'This Week',
      category: 'INTERVIEW',
      priority: 'MUST_DO',
      estimateMinutes: 45,
      dueAt: daysFromNow(2),
      domain: 'amazon.com',
      labels: [behavioralLabel.id],
    },
    {
      title: 'Follow up with Zomato recruiter',
      column: 'This Week',
      category: 'FOLLOW_UP',
      priority: 'MUST_DO',
      estimateMinutes: 10,
      dueAt: daysFromNow(-1),
      domain: 'zomato.com',
    },
    {
      title: 'Mock interview with a senior',
      column: 'In Progress',
      category: 'INTERVIEW',
      priority: 'SHOULD_DO',
      estimateMinutes: 60,
      dueAt: daysFromNow(3),
    },
    {
      title: 'Practise DBMS normalisation',
      column: 'Backlog',
      category: 'PREPARATION',
      priority: 'IF_TIME',
      estimateMinutes: 40,
    },
    {
      title: 'Add DriftWatch metrics to the resume',
      column: 'Backlog',
      category: 'ADMIN',
      priority: 'SHOULD_DO',
      estimateMinutes: 25,
    },
    {
      title: 'Arrays and hashing, 4 problems',
      column: 'Done',
      category: 'PREPARATION',
      priority: 'SHOULD_DO',
      estimateMinutes: 60,
      doneDaysAgo: 1,
      labels: [dsaLabel.id],
    },
    {
      title: 'OS scheduling revision',
      column: 'Done',
      category: 'PREPARATION',
      priority: 'SHOULD_DO',
      estimateMinutes: 45,
      doneDaysAgo: 3,
    },
    {
      title: 'Apply to Razorpay backend internship',
      column: 'Done',
      category: 'APPLICATION',
      priority: 'MUST_DO',
      estimateMinutes: 30,
      doneDaysAgo: 4,
      domain: 'razorpay.com',
    },
    {
      title: 'Two-pointer problems, 5 problems',
      column: 'Done',
      category: 'PREPARATION',
      priority: 'SHOULD_DO',
      estimateMinutes: 50,
      doneDaysAgo: 8,
      labels: [dsaLabel.id],
    },
    {
      title: 'SQL window functions',
      column: 'Done',
      category: 'PREPARATION',
      priority: 'SHOULD_DO',
      estimateMinutes: 40,
      doneDaysAgo: 10,
    },
  ];

  let seededTasks23 = 0;
  for (const [index, seed] of boardTaskSeeds.entries()) {
    const columnId = columnByName.get(seed.column);
    if (!columnId) continue;
    const companyId = seed.domain ? companyIdByDomain.get(seed.domain) : undefined;
    const existing = await prisma.task.findFirst({ where: { userId: user.id, title: seed.title } });
    const common = {
      columnId,
      category: seed.category,
      priority: seed.priority,
      estimateMinutes: seed.estimateMinutes,
      dueAt: seed.dueAt ?? null,
      companyId: companyId ?? null,
      sortOrder: index * 1024,
    };
    if (existing) {
      // Earlier seeds left these without a column or a due date: bring them onto the board.
      if (existing.columnId === null) {
        await prisma.task.update({
          where: { id: existing.id },
          data: { ...common, dueAt: existing.dueAt ?? common.dueAt },
        });
      }
      continue;
    }
    const done = seed.doneDaysAgo !== undefined;
    const completedAt = done ? daysFromNow(-(seed.doneDaysAgo as number)) : null;
    const task = await prisma.task.create({
      data: {
        userId: user.id,
        title: seed.title,
        ...common,
        status: done ? 'DONE' : seed.column === 'In Progress' ? 'IN_PROGRESS' : 'OPEN',
        completedAt,
        isDemo: true,
        topicId:
          seed.category === 'PREPARATION'
            ? (topics[index % Math.max(topics.length, 1)]?.id ?? null)
            : null,
        labels: { create: (seed.labels ?? []).map((labelId) => ({ labelId })) },
      },
    });
    if (done && seed.category === 'PREPARATION' && completedAt) {
      await prisma.studySession.create({
        data: {
          userId: user.id,
          taskId: task.id,
          topicId: task.topicId,
          minutes: seed.estimateMinutes,
          startedAt: new Date(completedAt.getTime() - seed.estimateMinutes * 60_000),
          endedAt: completedAt,
          isDemo: true,
        },
      });
    }
    seededTasks23 += 1;
  }

  // A few longer study sessions over the last six weeks, so the weekly study chart has a shape.
  if ((await prisma.studySession.count({ where: { userId: user.id, taskId: null } })) === 0) {
    const weeklyMinutes = [
      [90, 60],
      [120, 45, 60],
      [60, 75],
      [150, 60],
      [90, 120, 30],
      [105, 60],
    ];
    for (const [week, sessions] of weeklyMinutes.entries()) {
      for (const [i, minutes] of sessions.entries()) {
        const startedAt = new Date(Date.now() - ((5 - week) * 7 + 2 + i * 2) * DAY);
        await prisma.studySession.create({
          data: {
            userId: user.id,
            minutes,
            startedAt,
            endedAt: new Date(startedAt.getTime() + minutes * 60_000),
            topicId: topics[(week + i) % Math.max(topics.length, 1)]?.id ?? null,
            isDemo: true,
          },
        });
      }
    }
  }
  console.log(`  ${seededTasks23} demo tasks on the board`);

  // --- step 4.2: replies waiting in the Placement Inbox ---------------------
  await seedInbox(prisma, user.id);

  // --- step 5.2: rounds, questions, lessons and a repeated weakness ----------
  await seedMemory(prisma, user.id);

  // --- step 5.1 and 5.3: preparation plans, shaped by what was recorded ------
  await seedPreparation(prisma, user.id);

  console.log('Done. Everything above is marked isDemo, so a real import replaces it cleanly.');
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
