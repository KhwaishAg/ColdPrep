import { Injectable } from '@nestjs/common';
import type { CompanyInput, ContactInput, OpportunityInput } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OwnershipService } from '../common/ownership.service';
import { AuditService } from '../audit/audit.service';
import { ConflictError, DomainError, NotFoundError } from '../common/errors';

/**
 * Companies, contacts and opportunities (FR-020, manual path).
 *
 * Every query carries the owner (NFR-007). The one rule worth stating: a
 * company is unique per student by domain, so pasting "stripe.com" twice finds
 * the first rather than creating a second — and the error says which one.
 */
@Injectable()
export class OpportunityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly audit: AuditService,
  ) {}

  // ---- companies ----------------------------------------------------------

  listCompanies(userId: string, search?: string) {
    return this.prisma.company.findMany({
      where: {
        userId,
        isArchived: false,
        ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
      },
      orderBy: { name: 'asc' },
      include: { _count: { select: { opportunities: true, contacts: true } } },
    });
  }

  async getCompany(userId: string, id: string) {
    const company = await this.prisma.company.findFirst({
      where: { id, userId },
      include: {
        contacts: { orderBy: { createdAt: 'asc' } },
        opportunities: {
          orderBy: { createdAt: 'desc' },
          include: {
            applications: { select: { id: true, stage: true } },
            requirements: {
              orderBy: { sortOrder: 'asc' },
              select: {
                id: true,
                label: true,
                rawText: true,
                kind: true,
                isMandatory: true,
                minYears: true,
                skill: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!company) throw new NotFoundError('That company');
    return company;
  }

  async createCompany(userId: string, input: CompanyInput) {
    await this.assertDomainFree(userId, input.domain);
    return this.prisma.company.create({
      data: { userId, ...input, source: 'USER_ENTERED', confidence: 'CONFIRMED' },
    });
  }

  async updateCompany(userId: string, id: string, input: CompanyInput) {
    await this.ownership.assertOwned('company', id, userId, 'That company');
    await this.assertDomainFree(userId, input.domain, id);
    return this.prisma.company.update({ where: { id }, data: input });
  }

  /**
   * Deleting a company deletes the roles under it, and with them the applications and their whole
   * timelines, and the emails written to it (a cascade, by design, so nothing is left pointing at
   * nothing). That is history, so it is never a side effect (SRS 12.6, NFR-015): when there is
   * any, the request is refused with what it would take, and goes ahead only when asked again
   * with `withHistory`, which the screen does after showing the student the same words.
   */
  async deleteCompany(userId: string, id: string, withHistory = false) {
    await this.ownership.assertOwned('company', id, userId, 'That company');
    if (!withHistory) {
      const [applications, emails] = await Promise.all([
        this.prisma.application.count({ where: { userId, opportunity: { companyId: id } } }),
        this.prisma.outreach.count({
          where: {
            userId,
            companyId: id,
            status: { in: ['QUEUED', 'SENT', 'REPLIED', 'BOUNCED'] },
          },
        }),
      ]);
      if (applications > 0 || emails > 0) {
        const parts = [
          applications > 0
            ? `${applications} application${applications === 1 ? '' : 's'} and their history`
            : null,
          emails > 0 ? `${emails} sent email${emails === 1 ? '' : 's'}` : null,
        ].filter(Boolean);
        throw new DomainError(
          'HAS_HISTORY',
          `Deleting this company also deletes ${parts.join(' and ')}. That cannot be undone, and it changes your analytics.`,
          409,
          { applications: [String(applications)], emails: [String(emails)] },
        );
      }
    }
    await this.prisma.company.delete({ where: { id } });
    await this.audit.record({
      userId,
      action: 'RESOURCE_DELETED',
      entityType: 'Company',
      entityId: id,
    });
  }

  /**
   * Duplicate prevention by domain. The error carries the existing company's id
   * so the screen can offer "open it" instead of just refusing.
   */
  private async assertDomainFree(userId: string, domain: string | undefined, exceptId?: string) {
    if (!domain) return;
    const existing = await this.prisma.company.findFirst({
      where: { userId, domain, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true, name: true },
    });
    if (existing) {
      throw new DomainError('ALREADY_EXISTS', `You already track ${existing.name}.`, 409, {
        existingId: [existing.id],
      });
    }
  }

  // ---- contacts -----------------------------------------------------------

  async addContact(userId: string, companyId: string, input: ContactInput) {
    await this.ownership.assertOwned('company', companyId, userId, 'That company');
    return this.prisma.contact.create({
      data: { userId, companyId, ...input, source: 'USER_ENTERED', confidence: 'CONFIRMED' },
    });
  }

  async updateContact(userId: string, id: string, input: ContactInput) {
    await this.ownership.assertOwned('contact', id, userId, 'That contact');
    return this.prisma.contact.update({ where: { id }, data: input });
  }

  async deleteContact(userId: string, id: string) {
    await this.ownership.assertOwned('contact', id, userId, 'That contact');
    await this.prisma.contact.delete({ where: { id } });
  }

  listContacts(userId: string) {
    return this.prisma.contact.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      include: { company: { select: { id: true, name: true, logoUrl: true } } },
    });
  }

  // ---- opportunities ------------------------------------------------------

  listOpportunities(userId: string) {
    return this.prisma.opportunity.findMany({
      where: { userId, status: { not: 'ARCHIVED' } },
      orderBy: { createdAt: 'desc' },
      include: {
        company: { select: { id: true, name: true, logoUrl: true } },
        applications: { select: { id: true, stage: true } },
      },
    });
  }

  async createOpportunity(userId: string, input: OpportunityInput) {
    await this.ownership.assertOwned('company', input.companyId, userId, 'That company');
    const { closesAt, ...rest } = input;
    return this.prisma.opportunity.create({
      data: {
        userId,
        ...rest,
        closesAt: closesAt ? new Date(closesAt) : null,
        source: 'USER_ENTERED',
        confidence: 'CONFIRMED',
      },
    });
  }

  async updateOpportunity(userId: string, id: string, input: OpportunityInput) {
    await this.ownership.assertOwned('opportunity', id, userId, 'That opportunity');
    await this.ownership.assertOwned('company', input.companyId, userId, 'That company');
    const { closesAt, ...rest } = input;
    return this.prisma.opportunity.update({
      where: { id },
      data: { ...rest, closesAt: closesAt ? new Date(closesAt) : null },
    });
  }

  async deleteOpportunity(userId: string, id: string) {
    await this.ownership.assertOwned('opportunity', id, userId, 'That opportunity');
    const applications = await this.prisma.application.count({
      where: { opportunityId: id, userId },
    });
    if (applications > 0) {
      // Deleting would take the application and its whole timeline with it.
      throw new ConflictError(
        'That role has an application. Withdraw or archive the application instead.',
      );
    }
    await this.prisma.opportunity.delete({ where: { id } });
    await this.audit.record({
      userId,
      action: 'RESOURCE_DELETED',
      entityType: 'Opportunity',
      entityId: id,
    });
  }
}
