import type { PrismaClient, Prisma } from '@coldprep/db';

type DataSource =
  | 'USER_ENTERED'
  | 'USER_PASTED'
  | 'COMPANY_WEBSITE'
  | 'CAREERS_PAGE'
  | 'JOB_POSTING'
  | 'PUBLIC_API'
  | 'CAMPUS_NOTICE';
type Confidence = 'LOW' | 'MEDIUM' | 'HIGH' | 'CONFIRMED';
type OpportunityTypeValue =
  'INTERNSHIP' | 'FULL_TIME' | 'INTERNSHIP_PLUS_PPO' | 'APPRENTICESHIP' | 'CONTRACT';
type WorkModeValue = 'ONSITE' | 'HYBRID' | 'REMOTE' | 'UNKNOWN';
type RequirementKindValue =
  'SKILL' | 'QUALIFICATION' | 'EXPERIENCE' | 'RESPONSIBILITY' | 'ELIGIBILITY' | 'OTHER';

/**
 * Writing what was read (FR-020, FR-021, FR-022; SRS 12.3).
 *
 * One transaction, serialised per student and company, so two reads of the same
 * site cannot create two companies. Existing records are matched, not duplicated:
 * a company by its domain (then by name), a role by company and title. What the
 * student typed themselves is never overwritten: a read fills blanks, and adds
 * history (a new snapshot, new sources) alongside.
 */

export interface SourceRefPlan {
  /** Used to attach requirements to the page they came from. */
  key: string;
  url: string | null;
  title: string | null;
  source: DataSource;
  excerpt: string | null;
  retrievedAt: Date;
  confidence: Confidence;
  contentHash: string | null;
  fetchSkipped: boolean;
  skipReason: string | null;
}

export interface RequirementPlan {
  rawText: string;
  label: string;
  kind: RequirementKindValue;
  isMandatory: boolean;
  minYears: number | undefined;
  skillId: string | null;
  confidence: Confidence;
}

export interface OpportunityPlan {
  title: string;
  type: OpportunityTypeValue;
  status: 'OPEN' | 'CLOSED' | 'UNKNOWN';
  workMode: WorkModeValue;
  location?: string;
  description?: string;
  descriptionRaw?: string;
  stipendText?: string;
  ctcText?: string;
  applyUrl?: string;
  sourceUrl?: string;
  postedAt?: Date;
  closesAt?: Date;
  source: DataSource;
  confidence: Confidence;
  requirements: RequirementPlan[];
  /** Which source reference the requirements were read from. */
  refKey: string;
}

export interface SnapshotPlan {
  summary: string | null;
  isAiGenerated: boolean;
  promptVersion: string | null;
  modelVersion: string | null;
  confidence: Confidence;
  hiringSignalFound: boolean;
  data: Prisma.InputJsonValue;
  retrievedAt: Date;
}

export interface SavePlan {
  userId: string;
  now: Date;
  /** The company the student named, when they did. */
  companyId?: string;
  identity: {
    name: string;
    domain: string | null;
    websiteUrl?: string;
    careersUrl?: string;
    logoUrl?: string;
    description?: string;
    headquarters?: string;
    sizeLabel?: string;
  };
  companySource: { source: DataSource; url: string | null; confidence: Confidence };
  snapshot?: SnapshotPlan;
  refs: SourceRefPlan[];
  opportunity?: OpportunityPlan;
}

export interface SaveResult {
  companyId: string;
  opportunityId?: string;
  companyCreated: boolean;
  opportunityCreated: boolean;
  requirements: number;
  mappedSkills: number;
}

export async function savePlan(db: PrismaClient, plan: SavePlan): Promise<SaveResult> {
  const lockKey = `ingest:${plan.userId}:${plan.identity.domain ?? plan.identity.name.toLowerCase()}`;

  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      // ---- company: the student's own, by id, domain, then name ---------------
      let company = plan.companyId
        ? await tx.company.findFirst({ where: { id: plan.companyId, userId: plan.userId } })
        : null;
      if (!company && plan.identity.domain) {
        company = await tx.company.findFirst({
          where: { userId: plan.userId, domain: plan.identity.domain },
        });
      }
      if (!company) {
        company = await tx.company.findFirst({
          where: {
            userId: plan.userId,
            name: { equals: plan.identity.name, mode: 'insensitive' },
          },
        });
      }

      const id = plan.identity;
      let companyCreated = false;
      if (!company) {
        company = await tx.company.create({
          data: {
            userId: plan.userId,
            name: id.name,
            domain: id.domain,
            websiteUrl: id.websiteUrl,
            careersUrl: id.careersUrl,
            logoUrl: id.logoUrl,
            description: id.description,
            headquarters: id.headquarters,
            sizeLabel: id.sizeLabel,
            source: plan.companySource.source,
            sourceUrl: plan.companySource.url,
            sourceUpdatedAt: plan.now,
            confidence: plan.companySource.confidence,
          },
        });
        companyCreated = true;
      } else {
        // Fill blanks only. What the student entered stays as they entered it.
        const blank = (current: string | null, next: string | undefined | null) =>
          current === null || current === '' ? (next ?? undefined) : undefined;
        const fill: Prisma.CompanyUpdateInput = {
          domain: blank(company.domain, id.domain),
          websiteUrl: blank(company.websiteUrl, id.websiteUrl),
          careersUrl: blank(company.careersUrl, id.careersUrl),
          logoUrl: blank(company.logoUrl, id.logoUrl),
          description: blank(company.description, id.description),
          headquarters: blank(company.headquarters, id.headquarters),
          sizeLabel: blank(company.sizeLabel, id.sizeLabel),
        };
        if (company.source !== 'USER_ENTERED') {
          fill.sourceUpdatedAt = plan.now;
          fill.sourceUrl = plan.companySource.url ?? company.sourceUrl;
        }
        company = await tx.company.update({ where: { id: company.id }, data: fill });
      }

      // ---- snapshot and sources --------------------------------------------------
      const snapshot = plan.snapshot
        ? await tx.companySnapshot.create({
            data: {
              userId: plan.userId,
              companyId: company.id,
              data: plan.snapshot.data,
              summary: plan.snapshot.summary,
              isAiGenerated: plan.snapshot.isAiGenerated,
              promptVersion: plan.snapshot.promptVersion,
              modelVersion: plan.snapshot.modelVersion,
              confidence: plan.snapshot.confidence,
              hiringSignalFound: plan.snapshot.hiringSignalFound,
              retrievedAt: plan.snapshot.retrievedAt,
            },
          })
        : null;

      const refIds = new Map<string, string>();
      for (const ref of plan.refs) {
        const row = await tx.sourceReference.create({
          data: {
            userId: plan.userId,
            companyId: company.id,
            snapshotId: snapshot?.id ?? null,
            url: ref.url,
            title: ref.title,
            source: ref.source,
            excerpt: ref.excerpt,
            retrievedAt: ref.retrievedAt,
            confidence: ref.confidence,
            contentHash: ref.contentHash,
            fetchSkipped: ref.fetchSkipped,
            skipReason: ref.skipReason,
          },
        });
        refIds.set(ref.key, row.id);
      }

      // ---- the role --------------------------------------------------------------
      let opportunityId: string | undefined;
      let opportunityCreated = false;
      let mappedSkills = 0;
      let requirementCount = 0;
      const opp = plan.opportunity;
      if (opp) {
        const existing = await tx.opportunity.findFirst({
          where: {
            userId: plan.userId,
            companyId: company.id,
            title: { equals: opp.title, mode: 'insensitive' },
          },
        });
        const fields = {
          status: opp.status,
          workMode: opp.workMode,
          location: opp.location,
          description: opp.description,
          descriptionRaw: opp.descriptionRaw,
          stipendText: opp.stipendText,
          ctcText: opp.ctcText,
          applyUrl: opp.applyUrl,
          sourceUrl: opp.sourceUrl,
          postedAt: opp.postedAt,
          closesAt: opp.closesAt,
          source: opp.source,
          sourceUpdatedAt: plan.now,
          confidence: opp.confidence,
        };
        if (existing) {
          // A role the student made by hand keeps their wording for the fields they filled.
          const keep = (current: string | null, next: string | undefined) =>
            existing.source === 'USER_ENTERED' && current ? undefined : next;
          const row = await tx.opportunity.update({
            where: { id: existing.id },
            data: {
              ...fields,
              location: keep(existing.location, fields.location),
              description: keep(existing.description, fields.description),
              stipendText: keep(existing.stipendText, fields.stipendText),
              ctcText: keep(existing.ctcText, fields.ctcText),
              applyUrl: keep(existing.applyUrl, fields.applyUrl),
              source: existing.source === 'USER_ENTERED' ? undefined : fields.source,
            },
          });
          opportunityId = row.id;
          // Requirements are derived from the posting, so a fresh read replaces them.
          await tx.requirement.deleteMany({ where: { opportunityId: row.id } });
        } else {
          const row = await tx.opportunity.create({
            data: {
              userId: plan.userId,
              companyId: company.id,
              title: opp.title,
              type: opp.type,
              ...fields,
            },
          });
          opportunityId = row.id;
          opportunityCreated = true;
        }

        const sourceReferenceId = refIds.get(opp.refKey) ?? null;
        if (opp.requirements.length > 0) {
          await tx.requirement.createMany({
            data: opp.requirements.map((req, order) => ({
              opportunityId: opportunityId as string,
              rawText: req.rawText,
              label: req.label,
              kind: req.kind,
              isMandatory: req.isMandatory,
              minYears: req.minYears,
              skillId: req.skillId,
              confidence: req.confidence,
              sortOrder: order,
              sourceReferenceId,
            })),
          });
        }
        requirementCount = opp.requirements.length;
        mappedSkills = opp.requirements.filter((r) => r.skillId).length;
      }

      return {
        companyId: company.id,
        opportunityId,
        companyCreated,
        opportunityCreated,
        requirements: requirementCount,
        mappedSkills,
      };
    },
    { timeout: 20_000 },
  );
}
