import { Injectable } from '@nestjs/common';
import type {
  EducationInput,
  ExperienceInput,
  ProfileSummary,
  ProjectInput,
  StudentProfileInput,
  StudentSkillInput,
  TargetRoleInput,
} from '@coldprep/shared';
import { Prisma } from '@coldprep/db';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { NotFoundError } from '../common/errors';

const toDate = (value?: string): Date | null => (value ? new Date(value) : null);

/** A lower-case, hyphenated key so "React.js", "react js" and "React" meet in one catalogue row. */
export function skillSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.js\b/g, 'js')
    .replace(/[^a-z0-9+#]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The student's placement profile (FR-002, FR-003, FR-004).
 *
 * Every read and write is scoped by `userId` in the query itself (NFR-007), and
 * every meaningful change appends a `ProfileChange` row so the history the
 * student sees (FR-004) is a by-product of writing rather than a feature that
 * can fall out of step with the data.
 */
@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
  ) {}

  // ---- profile ------------------------------------------------------------

  /**
   * The student's profile, created on first read.
   *
   * `upsert` alone is not safe here: the onboarding page fires several requests
   * at once, each of which reaches this method before the row exists, and two
   * concurrent creates collide on the unique `userId` (P2002) — surfacing to the
   * student as a spurious "you already have that one". Losing the race is fine,
   * because the row now exists, so the loser simply reads it.
   */
  async getProfile(userId: string) {
    const existing = await this.prisma.studentProfile.findUnique({ where: { userId } });
    if (existing) return existing;

    try {
      return await this.prisma.studentProfile.create({ data: { userId } });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      return this.prisma.studentProfile.findUniqueOrThrow({ where: { userId } });
    }
  }

  async updateProfile(userId: string, input: Partial<StudentProfileInput>) {
    const before = await this.getProfile(userId);

    const { cgpa, cgpaScale, ...rest } = input;
    const data: Prisma.StudentProfileUpdateInput = {
      ...rest,
      ...(cgpa !== undefined ? { cgpa } : {}),
      ...(cgpaScale !== undefined ? { cgpaScale } : {}),
    };

    const updated = await this.prisma.studentProfile.update({ where: { userId }, data });

    // FR-004: record only what actually moved, field by field.
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of Object.keys(input) as (keyof StudentProfileInput)[]) {
      const from = (before as Record<string, unknown>)[key];
      const to = (updated as Record<string, unknown>)[key];
      if (String(from ?? '') !== String(to ?? ''))
        changed[key] = { from: scalar(from), to: scalar(to) };
    }

    if (Object.keys(changed).length > 0) {
      await this.log(
        userId,
        'profile',
        updated.id,
        summariseProfileChange(Object.keys(changed)),
        changed,
      );
    }
    return updated;
  }

  /** UI 44: onboarding progress and completion. */
  async setOnboarding(userId: string, step: number, completed: boolean) {
    await this.getProfile(userId);
    return this.prisma.studentProfile.update({
      where: { userId },
      data: {
        onboardingStep: step,
        ...(completed ? { onboardingCompletedAt: new Date() } : {}),
      },
    });
  }

  /** UI 30 AI Preferences. */
  async setAiPreferences(userId: string, prefs: { aiEnabled?: boolean; aiSuggestPlans?: boolean }) {
    const row = await this.prisma.studentProfile.update({ where: { userId }, data: prefs });
    await this.log(userId, 'ai-preferences', row.id, 'Changed AI preferences', prefs);
    return { aiEnabled: row.aiEnabled, aiSuggestPlans: row.aiSuggestPlans };
  }

  async summary(userId: string): Promise<ProfileSummary> {
    const [skills, projects, experiences, education, roles, resumes, evidenced] = await Promise.all(
      [
        this.prisma.studentSkill.count({ where: { userId } }),
        this.prisma.project.count({ where: { userId } }),
        this.prisma.experience.count({ where: { userId } }),
        this.prisma.education.count({ where: { userId } }),
        this.prisma.targetRole.count({ where: { userId, isActive: true } }),
        this.prisma.resume.count({ where: { userId } }),
        this.prisma.studentSkill.count({ where: { userId, evidence: { some: {} } } }),
      ],
    );

    return {
      skillCount: skills,
      projectCount: projects,
      experienceCount: experiences,
      educationCount: education,
      targetRoleCount: roles,
      unsupportedSkillCount: skills - evidenced,
      hasResume: resumes > 0,
    };
  }

  /** FR-004: the timestamped history the student can read. */
  history(userId: string, limit = 50) {
    return this.prisma.profileChange.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 200),
      select: { id: true, entityType: true, summary: true, source: true, createdAt: true },
    });
  }

  // ---- education ----------------------------------------------------------

  listEducation(userId: string) {
    return this.prisma.education.findMany({
      where: { userId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async addEducation(userId: string, input: EducationInput) {
    const row = await this.prisma.education.create({
      data: {
        userId,
        ...input,
        startDate: toDate(input.startDate),
        endDate: toDate(input.endDate),
      },
    });
    await this.log(userId, 'education', row.id, `Added education: ${row.institution}`);
    return row;
  }

  async updateEducation(userId: string, id: string, input: EducationInput) {
    await this.ownership.assertOwned('education', id, userId, 'That education entry');
    const row = await this.prisma.education.update({
      where: { id },
      data: { ...input, startDate: toDate(input.startDate), endDate: toDate(input.endDate) },
    });
    await this.log(userId, 'education', id, `Updated education: ${row.institution}`);
    return row;
  }

  async removeEducation(userId: string, id: string) {
    const row = await this.prisma.education.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundError('That education entry');
    await this.prisma.education.delete({ where: { id } });
    await this.log(userId, 'education', id, `Removed education: ${row.institution}`);
  }

  // ---- projects -----------------------------------------------------------

  listProjects(userId: string) {
    return this.prisma.project.findMany({
      where: { userId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async addProject(userId: string, input: ProjectInput) {
    const row = await this.prisma.project.create({
      data: {
        userId,
        ...input,
        startDate: toDate(input.startDate),
        endDate: toDate(input.endDate),
      },
    });
    await this.log(userId, 'project', row.id, `Added project: ${row.name}`);
    return row;
  }

  async updateProject(userId: string, id: string, input: ProjectInput) {
    await this.ownership.assertOwned('project', id, userId, 'That project');
    const row = await this.prisma.project.update({
      where: { id },
      data: { ...input, startDate: toDate(input.startDate), endDate: toDate(input.endDate) },
    });
    await this.log(userId, 'project', id, `Updated project: ${row.name}`);
    return row;
  }

  async removeProject(userId: string, id: string) {
    const row = await this.prisma.project.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundError('That project');
    await this.prisma.project.delete({ where: { id } });
    await this.log(userId, 'project', id, `Removed project: ${row.name}`);
  }

  // ---- experience ---------------------------------------------------------

  listExperiences(userId: string) {
    return this.prisma.experience.findMany({
      where: { userId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async addExperience(userId: string, input: ExperienceInput) {
    const row = await this.prisma.experience.create({
      data: {
        userId,
        ...input,
        startDate: toDate(input.startDate),
        endDate: toDate(input.endDate),
      },
    });
    await this.log(
      userId,
      'experience',
      row.id,
      `Added experience: ${row.role} at ${row.organization}`,
    );
    return row;
  }

  async updateExperience(userId: string, id: string, input: ExperienceInput) {
    await this.ownership.assertOwned('experience', id, userId, 'That experience');
    const row = await this.prisma.experience.update({
      where: { id },
      data: { ...input, startDate: toDate(input.startDate), endDate: toDate(input.endDate) },
    });
    await this.log(
      userId,
      'experience',
      id,
      `Updated experience: ${row.role} at ${row.organization}`,
    );
    return row;
  }

  async removeExperience(userId: string, id: string) {
    const row = await this.prisma.experience.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundError('That experience');
    await this.prisma.experience.delete({ where: { id } });
    await this.log(
      userId,
      'experience',
      id,
      `Removed experience: ${row.role} at ${row.organization}`,
    );
  }

  // ---- target roles -------------------------------------------------------

  listTargetRoles(userId: string) {
    return this.prisma.targetRole.findMany({
      where: { userId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async addTargetRole(userId: string, input: TargetRoleInput) {
    const row = await this.prisma.targetRole.create({ data: { userId, ...input } });
    await this.log(userId, 'target-role', row.id, `Added target role: ${row.title}`);
    return row;
  }

  async removeTargetRole(userId: string, id: string) {
    const row = await this.prisma.targetRole.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundError('That role');
    await this.prisma.targetRole.delete({ where: { id } });
    await this.log(userId, 'target-role', id, `Removed target role: ${row.title}`);
  }

  // ---- skills (FR-003) ----------------------------------------------------

  listSkills(userId: string) {
    return this.prisma.studentSkill.findMany({
      where: { userId },
      orderBy: [{ isHighlighted: 'desc' }, { createdAt: 'asc' }],
      include: {
        skill: { select: { name: true, category: true } },
        evidence: { select: { projectId: true, experienceId: true } },
      },
    });
  }

  /**
   * Adds or updates a skill, resolving the typed name onto the shared catalogue
   * so a job requirement later maps to the same row (FR-022). Evidence ids are
   * ownership-checked: a skill cannot cite someone else's project.
   */
  async upsertSkill(userId: string, input: StudentSkillInput) {
    await this.ownership.assertAllOwned('project', input.projectIds, userId, 'That project');
    await this.ownership.assertAllOwned(
      'experience',
      input.experienceIds,
      userId,
      'That experience',
    );

    const slug = skillSlug(input.skillName);
    let skill = await this.prisma.skill.findFirst({
      where: { OR: [{ slug }, { aliases: { has: input.skillName.toLowerCase() } }] },
    });
    skill ??= await this.prisma.skill.create({
      data: { slug, name: input.skillName.trim(), category: input.category ?? 'TOOL', aliases: [] },
    });

    const existing = await this.prisma.studentSkill.findUnique({
      where: { userId_skillId: { userId, skillId: skill.id } },
    });

    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.studentSkill.upsert({
        where: { userId_skillId: { userId, skillId: skill.id } },
        create: {
          userId,
          skillId: skill.id,
          proficiency: input.proficiency,
          note: input.note ?? null,
          yearsUsed: input.yearsUsed ?? null,
          isHighlighted: input.isHighlighted,
        },
        update: {
          proficiency: input.proficiency,
          note: input.note ?? null,
          yearsUsed: input.yearsUsed ?? null,
          isHighlighted: input.isHighlighted,
        },
      });

      await tx.skillEvidence.deleteMany({ where: { studentSkillId: saved.id } });
      const links = [
        ...input.projectIds.map((projectId) => ({ studentSkillId: saved.id, projectId })),
        ...input.experienceIds.map((experienceId) => ({ studentSkillId: saved.id, experienceId })),
      ];
      if (links.length > 0) await tx.skillEvidence.createMany({ data: links });
      return saved;
    });

    await this.log(
      userId,
      'skill',
      row.id,
      existing ? `Updated skill: ${skill.name}` : `Added skill: ${skill.name}`,
    );
    return row;
  }

  async removeSkill(userId: string, id: string) {
    const row = await this.prisma.studentSkill.findFirst({
      where: { id, userId },
      include: { skill: true },
    });
    if (!row) throw new NotFoundError('That skill');
    await this.prisma.studentSkill.delete({ where: { id } });
    await this.log(userId, 'skill', id, `Removed skill: ${row.skill.name}`);
  }

  // ---- history ------------------------------------------------------------

  async log(
    userId: string,
    entityType: string,
    entityId: string | null,
    summary: string,
    changes: Record<string, unknown> = {},
    source: 'USER' | 'RESUME_IMPORT' | 'SYSTEM' = 'USER',
  ): Promise<void> {
    await this.prisma.profileChange.create({
      data: {
        userId,
        entityType,
        entityId,
        summary,
        changes: changes as Prisma.InputJsonValue,
        source,
      },
    });
  }
}

function scalar(value: unknown): unknown {
  if (value && typeof value === 'object' && 'toString' in value) return String(value);
  return value ?? null;
}

const FIELD_LABELS: Record<string, string> = {
  cgpa: 'CGPA',
  graduationYear: 'graduation year',
  targetEmployment: 'what you are targeting',
  activeBacklogs: 'active backlogs',
  totalBacklogs: 'total backlogs',
};

function summariseProfileChange(fields: string[]): string {
  const labels = fields.map(
    (field) => FIELD_LABELS[field] ?? field.replace(/([A-Z])/g, ' $1').toLowerCase(),
  );
  return `Updated ${labels.slice(0, 3).join(', ')}${labels.length > 3 ? ` and ${labels.length - 3} more` : ''}`;
}
