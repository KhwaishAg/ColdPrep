import { assessFit, type DraftSource } from '@coldprep/shared';
import type { PrismaClient } from '../generated/prisma';
import { loadFitInputs } from './fit';

/**
 * Loads what an outreach draft may draw on, and stores drafts (FR-024, FR-025).
 *
 * Shared by the API (the composer's panel) and the worker (writing a draft), so both
 * see exactly the same facts and a draft is checked against what it was written from.
 * Every read is scoped by `userId` (NFR-007).
 */

export interface DraftTarget {
  companyId: string;
  opportunityId: string | null;
  contactId: string | null;
}

export type LoadedDraftSource =
  | { ok: true; source: DraftSource; target: DraftTarget }
  | { ok: false; reason: 'NOT_FOUND' | 'CONTACT_MISMATCH' };

export async function loadDraftSource(
  prisma: PrismaClient,
  userId: string,
  want: {
    opportunityId?: string | null;
    companyId?: string | null;
    contactId?: string | null;
    /** The student's own note for the draft, which its checks then allow (see `DraftSource`). */
    guidance?: string | null;
  },
): Promise<LoadedDraftSource> {
  let opportunity: {
    id: string;
    companyId: string;
    title: string;
    type: string;
    location: string | null;
    source: string;
    requirements: { label: string | null; rawText: string; isMandatory: boolean; kind: string }[];
  } | null = null;

  if (want.opportunityId) {
    opportunity = await prisma.opportunity.findFirst({
      where: { id: want.opportunityId, userId },
      select: {
        id: true,
        companyId: true,
        title: true,
        type: true,
        location: true,
        source: true,
        requirements: {
          orderBy: { sortOrder: 'asc' },
          select: { label: true, rawText: true, isMandatory: true, kind: true },
        },
      },
    });
    if (!opportunity) return { ok: false, reason: 'NOT_FOUND' };
  }
  const companyId = opportunity?.companyId ?? want.companyId ?? null;
  if (!companyId) return { ok: false, reason: 'NOT_FOUND' };

  const company = await prisma.company.findFirst({
    where: { id: companyId, userId },
    select: {
      id: true,
      name: true,
      domain: true,
      websiteUrl: true,
      description: true,
      source: true,
    },
  });
  if (!company) return { ok: false, reason: 'NOT_FOUND' };

  let contact: { id: string; name: string; role: string | null; email: string | null } | null =
    null;
  if (want.contactId) {
    const found = await prisma.contact.findFirst({
      where: { id: want.contactId, userId },
      select: { id: true, name: true, role: true, email: true, companyId: true },
    });
    if (!found) return { ok: false, reason: 'NOT_FOUND' };
    if (found.companyId !== company.id) return { ok: false, reason: 'CONTACT_MISMATCH' };
    contact = found;
  }

  const [user, profile, projects, experiences, skills, snapshot] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    prisma.studentProfile.findUnique({
      where: { userId },
      select: {
        headline: true,
        summary: true,
        college: true,
        degree: true,
        branch: true,
        graduationYear: true,
        githubUrl: true,
        linkedinUrl: true,
        portfolioUrl: true,
      },
    }),
    prisma.project.findMany({
      where: { userId },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        name: true,
        description: true,
        stack: true,
        metrics: true,
        isHighlighted: true,
      },
    }),
    prisma.experience.findMany({
      where: { userId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, organization: true, role: true, description: true },
    }),
    prisma.studentSkill.findMany({
      where: { userId },
      select: {
        proficiency: true,
        skill: { select: { id: true, name: true } },
        _count: { select: { evidence: true } },
      },
    }),
    prisma.companySnapshot.findFirst({
      where: { companyId: company.id, userId },
      orderBy: { retrievedAt: 'desc' },
      select: { summary: true, hiringSignalFound: true, data: true },
    }),
  ]);

  // What the fit check found relevant, so the draft leads with it.
  const relevantKeys: string[] = [];
  if (opportunity) {
    const fit = await loadFitInputs(prisma, userId, opportunity.id);
    if (fit?.profileReady) {
      for (const e of assessFit({
        profile: fit.profile,
        requirements: fit.requirements,
        opportunity: fit.opportunity,
      }).evidence) {
        if (e.evidenceType === 'PROJECT' && e.evidenceId)
          relevantKeys.push(`project:${e.evidenceId}`);
        if (e.evidenceType === 'EXPERIENCE' && e.evidenceId)
          relevantKeys.push(`experience:${e.evidenceId}`);
        if (e.evidenceType === 'SKILL' && e.evidenceId) relevantKeys.push(`skill:${e.evidenceId}`);
      }
    }
  }

  const data = (snapshot?.data ?? {}) as {
    products?: string[];
    technologies?: string[];
    locations?: string[];
  };

  return {
    ok: true,
    target: {
      companyId: company.id,
      opportunityId: opportunity?.id ?? null,
      contactId: contact?.id ?? null,
    },
    source: {
      student: {
        name: user?.name ?? 'Student',
        headline: profile?.headline ?? null,
        summary: profile?.summary ?? null,
        college: profile?.college ?? null,
        degree: profile?.degree ?? null,
        branch: profile?.branch ?? null,
        graduationYear: profile?.graduationYear ?? null,
        githubUrl: profile?.githubUrl ?? null,
        linkedinUrl: profile?.linkedinUrl ?? null,
        portfolioUrl: profile?.portfolioUrl ?? null,
      },
      projects,
      experiences,
      skills: skills.map((s) => ({
        skillId: s.skill.id,
        name: s.skill.name,
        proficiency: s.proficiency,
        backed: s._count.evidence > 0,
      })),
      company: {
        name: company.name,
        domain: company.domain,
        websiteUrl: company.websiteUrl,
        about: snapshot?.summary ?? company.description,
        products: data.products ?? [],
        technologies: data.technologies ?? [],
        locations: data.locations ?? [],
        hiringSignal: snapshot?.hiringSignalFound ?? false,
      },
      role: opportunity
        ? {
            title: opportunity.title,
            type: opportunity.type,
            location: opportunity.location,
            fromPosting: opportunity.source === 'JOB_POSTING',
            requirements: opportunity.requirements
              .filter(
                (r) => r.kind === 'SKILL' || r.kind === 'QUALIFICATION' || r.kind === 'EXPERIENCE',
              )
              .map((r) => ({ label: r.label ?? r.rawText, isMandatory: r.isMandatory })),
          }
        : null,
      contact: contact ? { name: contact.name, role: contact.role, email: contact.email } : null,
      relevantKeys,
      guidance: want.guidance ?? null,
    },
  };
}

export interface SaveDraftArgs {
  userId: string;
  subject: string;
  body: string;
  isAiGenerated: boolean;
  promptVersion?: string | null;
  modelVersion?: string | null;
  /** The facts the draft was allowed to use and said it used, for review after the fact (SRS 11). */
  groundingRefs?: string[];
  /**
   * The student's note for this draft. Left out, the one already on the outreach stays;
   * an empty string clears it.
   */
  guidance?: string;
  /** Set when the student wrote it. */
  editedByUser?: boolean;
  isDemo?: boolean;
}

/** A new outreach with its first draft. Never sent: a send needs confirmation (FR-026). */
export async function createOutreachWithDraft(
  prisma: PrismaClient,
  target: DraftTarget,
  draft: SaveDraftArgs,
) {
  return prisma.outreach.create({
    data: {
      userId: draft.userId,
      status: 'DRAFT',
      subject: draft.subject,
      companyId: target.companyId,
      opportunityId: target.opportunityId,
      contactId: target.contactId,
      guidance: draft.guidance?.trim() ? draft.guidance.trim() : null,
      isDemo: draft.isDemo ?? false,
      drafts: {
        create: {
          userId: draft.userId,
          version: 1,
          subject: draft.subject,
          body: draft.body,
          isAiGenerated: draft.isAiGenerated,
          promptVersion: draft.promptVersion ?? null,
          modelVersion: draft.modelVersion ?? null,
          groundingRefs: draft.groundingRefs ?? [],
          editedByUserAt: draft.editedByUser ? new Date() : null,
          isDemo: draft.isDemo ?? false,
        },
      },
    },
    include: { drafts: true },
  });
}

/** The next version of a draft. Earlier versions are kept, so an AI draft is never overwritten. */
export async function addDraftVersion(
  prisma: PrismaClient,
  outreachId: string,
  draft: SaveDraftArgs,
) {
  return prisma.$transaction(async (tx) => {
    const latest = await tx.emailDraft.findFirst({
      where: { outreachId, userId: draft.userId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const row = await tx.emailDraft.create({
      data: {
        userId: draft.userId,
        outreachId,
        version: (latest?.version ?? 0) + 1,
        subject: draft.subject,
        body: draft.body,
        isAiGenerated: draft.isAiGenerated,
        promptVersion: draft.promptVersion ?? null,
        modelVersion: draft.modelVersion ?? null,
        groundingRefs: draft.groundingRefs ?? [],
        editedByUserAt: draft.editedByUser ? new Date() : null,
      },
    });
    await tx.outreach.update({
      where: { id: outreachId },
      data: {
        subject: draft.subject,
        ...(draft.guidance !== undefined ? { guidance: draft.guidance.trim() || null } : {}),
      },
    });
    return row;
  });
}
