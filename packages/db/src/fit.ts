import { createHash } from 'node:crypto';
import {
  FIT_ENGINE_VERSION,
  type FitEvidence,
  type FitGap,
  type FitNote,
  type FitProfileInput,
  type FitRequirementInput,
  type FitResult,
  type FitSkillInput,
} from '@coldprep/shared';
import type { PrismaClient } from '../generated/prisma';

/**
 * Loads what a fit is worked out from, and stores the result (FR-023, SRS 3.5).
 *
 * Shared by the API (is the latest fit stale?), the worker (work one out) and the
 * seed, which is why it lives here: all three need to read the profile the same
 * way, and a digest that differed between them would call a fresh fit stale.
 *
 * Every read is scoped by `userId` (NFR-007).
 */

export interface FitItemFact {
  /** `skill:<catalogue id>`, `project:<id>` or `experience:<id>`. */
  key: string;
  type: 'SKILL' | 'PROJECT' | 'EXPERIENCE';
  id: string;
  name: string;
  /** All the text a model is shown about it. */
  text: string;
}

export interface LoadedFit {
  opportunity: {
    id: string;
    title: string;
    type: string;
    location: string | null;
    workMode: string;
    companyName: string;
  };
  profile: FitProfileInput;
  requirements: FitRequirementInput[];
  /** The profile as items a model may point at. */
  items: FitItemFact[];
  /** Hash of everything the score depends on. Equal digests mean the same answer. */
  digest: string;
  /** True when the profile has anything to compare against. */
  profileReady: boolean;
}

const num = (v: { toString(): string } | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v.toString());

export async function loadFitInputs(
  prisma: PrismaClient,
  userId: string,
  opportunityId: string,
): Promise<LoadedFit | null> {
  const opportunity = await prisma.opportunity.findFirst({
    where: { id: opportunityId, userId },
    select: {
      id: true,
      title: true,
      type: true,
      location: true,
      workMode: true,
      company: { select: { name: true } },
      requirements: {
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          label: true,
          rawText: true,
          kind: true,
          isMandatory: true,
          minYears: true,
          skillId: true,
        },
      },
    },
  });
  if (!opportunity) return null;

  const [profile, skills, projects, experiences] = await Promise.all([
    prisma.studentProfile.findUnique({
      where: { userId },
      select: {
        degree: true,
        branch: true,
        graduationYear: true,
        cgpa: true,
        cgpaScale: true,
        preferredLocations: true,
        targetEmployment: true,
      },
    }),
    prisma.studentSkill.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        proficiency: true,
        yearsUsed: true,
        skill: { select: { id: true, slug: true, name: true, aliases: true } },
        evidence: {
          select: {
            project: { select: { id: true, name: true } },
            experience: { select: { id: true, organization: true } },
          },
        },
      },
    }),
    prisma.project.findMany({
      where: { userId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, description: true, stack: true, metrics: true },
    }),
    prisma.experience.findMany({
      where: { userId },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        organization: true,
        role: true,
        description: true,
        startDate: true,
        endDate: true,
        isCurrent: true,
      },
    }),
  ]);

  const fitProfile: FitProfileInput = {
    degree: profile?.degree ?? null,
    branch: profile?.branch ?? null,
    graduationYear: profile?.graduationYear ?? null,
    cgpa: num(profile?.cgpa),
    cgpaScale: num(profile?.cgpaScale) ?? 10,
    preferredLocations: profile?.preferredLocations ?? [],
    targetEmployment: profile?.targetEmployment ?? 'BOTH',
    skills: skills.map((s) => ({
      skillId: s.skill.id,
      slug: s.skill.slug,
      name: s.skill.name,
      aliases: s.skill.aliases,
      proficiency: s.proficiency,
      yearsUsed: num(s.yearsUsed),
      evidence: s.evidence.flatMap((e): FitSkillInput['evidence'][number][] => {
        if (e.project) return [{ type: 'PROJECT', id: e.project.id, name: e.project.name }];
        if (e.experience)
          return [{ type: 'EXPERIENCE', id: e.experience.id, name: e.experience.organization }];
        return [];
      }),
    })),
    projects,
    experiences: experiences.map((e) => ({
      id: e.id,
      organization: e.organization,
      role: e.role,
      description: e.description,
      startDate: e.startDate?.toISOString() ?? null,
      endDate: e.endDate?.toISOString() ?? null,
      isCurrent: e.isCurrent,
    })),
  };

  const requirements: FitRequirementInput[] = opportunity.requirements.map((r) => ({
    id: r.id,
    label: r.label ?? r.rawText,
    rawText: r.rawText,
    kind: r.kind,
    isMandatory: r.isMandatory,
    minYears: num(r.minYears),
    skillId: r.skillId,
  }));

  const items: FitItemFact[] = [
    ...fitProfile.skills.map((s) => ({
      key: `skill:${s.skillId}`,
      type: 'SKILL' as const,
      id: s.skillId,
      name: s.name,
      text: `${s.name} (${s.proficiency.toLowerCase()})`,
    })),
    ...fitProfile.projects.map((p) => ({
      key: `project:${p.id}`,
      type: 'PROJECT' as const,
      id: p.id,
      name: p.name,
      text: [p.name, p.description, p.stack.join(', '), p.metrics.join('; ')]
        .filter(Boolean)
        .join('. '),
    })),
    ...fitProfile.experiences.map((e) => ({
      key: `experience:${e.id}`,
      type: 'EXPERIENCE' as const,
      id: e.id,
      name: e.organization,
      text: [`${e.role} at ${e.organization}`, e.description].filter(Boolean).join('. '),
    })),
  ];

  // What the score depends on, and nothing else. Requirement ids are left out because a
  // fresh read of a posting makes new ones for the same words.
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        engine: FIT_ENGINE_VERSION,
        profile: fitProfile,
        requirements: requirements.map((r) => [
          r.label,
          r.rawText,
          r.kind,
          r.isMandatory,
          r.minYears,
          r.skillId,
        ]),
        opportunity: {
          type: opportunity.type,
          location: opportunity.location,
          workMode: opportunity.workMode,
        },
      }),
    )
    .digest('hex');

  return {
    opportunity: {
      id: opportunity.id,
      title: opportunity.title,
      type: opportunity.type,
      location: opportunity.location,
      workMode: opportunity.workMode,
      companyName: opportunity.company.name,
    },
    profile: fitProfile,
    requirements,
    items,
    digest,
    profileReady: skills.length + projects.length + experiences.length > 0,
  };
}

export interface SaveFitArgs {
  userId: string;
  opportunityId: string;
  result: FitResult;
  summary: string;
  summaryIsAi: boolean;
  digest: string;
  /** `fit-engine@1`, plus the model that helped, if one did. */
  modelVersion: string;
  promptVersion: string | null;
  isDemo?: boolean;
}

export async function saveFitAssessment(prisma: PrismaClient, args: SaveFitArgs) {
  return prisma.fitAssessment.create({
    data: {
      userId: args.userId,
      opportunityId: args.opportunityId,
      score: args.result.score,
      band: args.result.band,
      scoredCount: args.result.scoredCount,
      evidence: args.result.evidence as unknown as object,
      gaps: args.result.gaps as unknown as object,
      notes: args.result.notes as unknown as object,
      summary: args.summary,
      summaryIsAi: args.summaryIsAi,
      modelVersion: args.modelVersion,
      promptVersion: args.promptVersion,
      inputsDigest: args.digest,
      isDemo: args.isDemo ?? false,
    },
  });
}

/** What a stored assessment looks like once read back. */
export interface StoredFit {
  id: string;
  score: number | null;
  band: string | null;
  scoredCount: number;
  evidence: FitEvidence[];
  gaps: FitGap[];
  notes: FitNote[];
  summary: string | null;
  summaryIsAi: boolean;
  modelVersion: string | null;
  promptVersion: string | null;
  inputsDigest: string | null;
  isDemo: boolean;
  createdAt: Date;
}

export async function latestFit(
  prisma: PrismaClient,
  userId: string,
  opportunityId: string,
): Promise<StoredFit | null> {
  const row = await prisma.fitAssessment.findFirst({
    where: { userId, opportunityId },
    orderBy: { createdAt: 'desc' },
  });
  return row as unknown as StoredFit | null;
}
