import { Injectable } from '@nestjs/common';
import { readApplicationSheet, type ImportRow, type ImportSheet } from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OpportunityService } from '../opportunity/opportunity.service';
import { ApplicationService } from './application.service';

export type ImportRowStatus = 'NEW' | 'EXISTS' | 'INVALID';
export type ImportOutcome = 'CREATED' | 'EXISTS' | 'SKIPPED' | 'FAILED';

export interface ImportPreview {
  delimiter: ImportSheet['delimiter'];
  ignoredColumns: string[];
  problems: string[];
  rows: (ImportRow & { status: ImportRowStatus })[];
  counts: { new: number; exists: number; invalid: number };
}

export interface ImportResult {
  created: number;
  existed: number;
  skipped: number;
  failed: number;
  rows: { line: number; company: string; role: string; outcome: ImportOutcome; message?: string }[];
}

const key = (company: string, role: string): string =>
  `${company.trim().toLowerCase()}|${role.trim().toLowerCase()}`;

/**
 * Bringing a student's own spreadsheet in (CSV).
 *
 * The file is read here, again, on import: the browser only ever sends the text it was given,
 * never rows it edited, so what is created is exactly what the preview of that same text showed.
 * Everything goes through the same services as adding by hand, so the rules hold: a company is
 * reused by name, a role is not duplicated, an application that already exists is left alone,
 * and each new one gets its own `CREATED` event (NFR-015). Nothing is overwritten and nothing is
 * deleted; a second import of the same file creates nothing.
 */
@Injectable()
export class ApplicationImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly opportunities: OpportunityService,
    private readonly applications: ApplicationService,
  ) {}

  async preview(userId: string, csv: string): Promise<ImportPreview> {
    const sheet = readApplicationSheet(csv);
    const existing = await this.existing(userId);
    const rows = sheet.rows.map((r) => ({
      ...r,
      status: (r.problems.length > 0
        ? 'INVALID'
        : existing.has(key(r.company, r.role))
          ? 'EXISTS'
          : 'NEW') as ImportRowStatus,
    }));
    return {
      delimiter: sheet.delimiter,
      ignoredColumns: sheet.ignoredColumns,
      problems: sheet.problems,
      rows,
      counts: {
        new: rows.filter((r) => r.status === 'NEW').length,
        exists: rows.filter((r) => r.status === 'EXISTS').length,
        invalid: rows.filter((r) => r.status === 'INVALID').length,
      },
    };
  }

  async commit(userId: string, csv: string): Promise<ImportResult> {
    const sheet = readApplicationSheet(csv);
    const result: ImportResult = { created: 0, existed: 0, skipped: 0, failed: 0, rows: [] };
    const companyIds = new Map(
      (
        await this.prisma.company.findMany({ where: { userId }, select: { id: true, name: true } })
      ).map((c) => [c.name.trim().toLowerCase(), c.id] as const),
    );

    for (const row of sheet.rows) {
      const base = { line: row.line, company: row.company, role: row.role };
      if (row.problems.length > 0) {
        result.skipped += 1;
        result.rows.push({ ...base, outcome: 'SKIPPED', message: row.problems[0] });
        continue;
      }
      try {
        let companyId = companyIds.get(row.company.toLowerCase());
        if (!companyId) {
          const company = await this.opportunities.createCompany(userId, {
            name: row.company,
            domain: undefined,
            websiteUrl: undefined,
            careersUrl: undefined,
            industry: undefined,
            headquarters: undefined,
            sizeLabel: undefined,
            description: undefined,
          });
          companyId = company.id;
          companyIds.set(row.company.toLowerCase(), companyId);
        }

        let opportunity = await this.prisma.opportunity.findFirst({
          where: { userId, companyId, title: { equals: row.role, mode: 'insensitive' } },
          select: { id: true },
        });
        opportunity ??= await this.opportunities.createOpportunity(userId, {
          companyId,
          title: row.role,
          type: row.type,
          workMode: 'UNKNOWN',
          location: row.location,
          applyUrl: row.link,
          description: undefined,
          stipendText: undefined,
          ctcText: undefined,
          sourceUrl: undefined,
        });

        const already = await this.prisma.application.findFirst({
          where: { userId, opportunityId: opportunity.id },
          select: { id: true },
        });
        if (already) {
          result.existed += 1;
          result.rows.push({ ...base, outcome: 'EXISTS', message: 'You already have this one.' });
          continue;
        }

        const notes = [
          'Imported from a spreadsheet.',
          row.appliedOn ? `Applied on ${row.appliedOn}.` : null,
          row.notes ?? null,
        ]
          .filter(Boolean)
          .join(' ')
          .slice(0, 2000);
        await this.applications.create(userId, {
          opportunityId: opportunity.id,
          channel: row.channel,
          stage: row.stage,
          notes,
        });
        result.created += 1;
        result.rows.push({ ...base, outcome: 'CREATED' });
      } catch (error) {
        result.failed += 1;
        result.rows.push({
          ...base,
          outcome: 'FAILED',
          message: error instanceof Error ? error.message : 'That row could not be saved.',
        });
      }
    }
    return result;
  }

  /** Every company-and-role the student already has an application for, lower-cased. */
  private async existing(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.application.findMany({
      where: { userId },
      select: { opportunity: { select: { title: true, company: { select: { name: true } } } } },
    });
    return new Set(rows.map((a) => key(a.opportunity.company.name, a.opportunity.title)));
  }
}
