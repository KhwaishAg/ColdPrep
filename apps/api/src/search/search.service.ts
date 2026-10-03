import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface SearchHit {
  id: string;
  kind: 'company' | 'application' | 'opportunity' | 'contact' | 'task';
  title: string;
  subtitle: string | null;
  href: string;
  logoUrl?: string | null;
}

const PER_KIND = 5;

/**
 * Global search (UI §8, §6.1): companies, applications, tasks, contacts and
 * opportunities. Every query is scoped by owner (NFR-007), and the term only ever
 * reaches the database as a bound parameter.
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(userId: string, rawQuery: string): Promise<SearchHit[]> {
    const q = rawQuery.trim().slice(0, 100);
    if (!q) return this.recent(userId);

    const match = { contains: q, mode: 'insensitive' as const };
    const [companies, applications, opportunities, contacts, tasks] = await Promise.all([
      this.prisma.company.findMany({
        where: { userId, name: match },
        take: PER_KIND,
        orderBy: { name: 'asc' },
      }),
      this.prisma.application.findMany({
        where: {
          userId,
          OR: [{ opportunity: { title: match } }, { opportunity: { company: { name: match } } }],
        },
        take: PER_KIND,
        orderBy: { lastActivityAt: 'desc' },
        include: {
          opportunity: {
            select: { title: true, company: { select: { name: true, logoUrl: true } } },
          },
        },
      }),
      this.prisma.opportunity.findMany({
        where: { userId, title: match },
        take: PER_KIND,
        include: { company: { select: { id: true, name: true, logoUrl: true } } },
      }),
      this.prisma.contact.findMany({
        where: { userId, OR: [{ name: match }, { email: match }] },
        take: PER_KIND,
        include: { company: { select: { id: true, name: true } } },
      }),
      this.prisma.task.findMany({
        where: { userId, title: match },
        take: PER_KIND,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return [
      ...applications.map<SearchHit>((a) => ({
        id: a.id,
        kind: 'application',
        title: a.opportunity.company.name,
        subtitle: `${a.opportunity.title} · Application`,
        href: `/applications/${a.id}`,
        logoUrl: a.opportunity.company.logoUrl,
      })),
      ...companies.map<SearchHit>((c) => ({
        id: c.id,
        kind: 'company',
        title: c.name,
        subtitle: 'Company',
        href: `/companies/${c.id}`,
        logoUrl: c.logoUrl,
      })),
      ...opportunities.map<SearchHit>((o) => ({
        id: o.id,
        kind: 'opportunity',
        title: o.title,
        subtitle: `${o.company.name} · Opportunity`,
        href: `/companies/${o.company.id}`,
        logoUrl: o.company.logoUrl,
      })),
      ...contacts.map<SearchHit>((c) => ({
        id: c.id,
        kind: 'contact',
        title: c.name,
        subtitle: `${c.company.name} · Contact`,
        href: `/companies/${c.company.id}`,
      })),
      ...tasks.map<SearchHit>((t) => ({
        id: t.id,
        kind: 'task',
        title: t.title,
        subtitle: 'Task',
        href: '/tasks',
      })),
    ];
  }

  /** What the palette shows before anything is typed (UI §8: "Recent"). */
  private async recent(userId: string): Promise<SearchHit[]> {
    const applications = await this.prisma.application.findMany({
      where: { userId, isArchived: false },
      orderBy: { lastActivityAt: 'desc' },
      take: 6,
      include: {
        opportunity: {
          select: { title: true, company: { select: { name: true, logoUrl: true } } },
        },
      },
    });
    return applications.map<SearchHit>((a) => ({
      id: a.id,
      kind: 'application',
      title: a.opportunity.company.name,
      subtitle: `${a.opportunity.title} · Application`,
      href: `/applications/${a.id}`,
      logoUrl: a.opportunity.company.logoUrl,
    }));
  }
}
