'use client';

import * as React from 'react';
import Link from 'next/link';
import { STAGE_LABELS, type ApplicationStage } from '@coldprep/shared';
import { useApiResource } from '@/lib/use-api-resource';
import { Section, SectionRow } from '@/components/layout/section';
import { Badge } from '@/components/ui/badge';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import { DataState } from '@/components/shared/data-state';
import { EmptyState } from '@/components/shared/empty-state';
import { SkeletonRows } from '@/components/shared/skeleton';

interface CompanyFull {
  id: string;
  name: string;
  domain: string | null;
  websiteUrl: string | null;
  logoUrl: string | null;
  industry: string | null;
  headquarters: string | null;
  sizeLabel: string | null;
  description: string | null;
  source: string;
  isDemo: boolean;
  contacts: { id: string; name: string; role: string | null; email: string | null }[];
  opportunities: {
    id: string;
    title: string;
    type: string;
    location: string | null;
    applications: { id: string; stage: ApplicationStage }[];
  }[];
}

/**
 * Company detail (UI §19): header, about, and the roles you are tracking.
 *
 * The sourced "About", links and requirements fill in with ingestion (step 3.1),
 * and Why You Fit, Potential Gaps and Your Match with the fit engine (step 3.2).
 * Those sections are present now and say so, rather than being absent and then
 * appearing without warning. Nothing here claims a company is hiring: that
 * needs current retrieved data (SRS §2.5).
 */
export function CompanyDetail({ id }: { id: string }): React.ReactElement {
  const company = useApiResource<CompanyFull>(`/companies/${id}`);

  return (
    <DataState
      status={company.status}
      data={company.data}
      loading={<SkeletonRows rows={4} />}
      empty={{
        iconName: 'Building2',
        title: 'That company is not here.',
        description: 'It may have been removed.',
      }}
      error={{ message: company.error?.message, onRetry: company.reload }}
    >
      {(c) => (
        <>
          <div className="mb-5 flex items-start gap-4">
            <CompanyAvatar name={c.name} logoUrl={c.logoUrl} size="lg" />
            <div className="min-w-0 flex-1">
              <h1>
                {c.name}
                {c.isDemo ? (
                  <Badge appearance="outline" className="ml-2 align-middle">
                    Demo
                  </Badge>
                ) : null}
              </h1>
              <p className="mt-0.5 text-[13px] text-text-secondary">
                {[c.industry, c.headquarters, c.sizeLabel].filter(Boolean).join(' · ') ||
                  'Add details as you learn them.'}
              </p>
              {c.websiteUrl ? (
                <a
                  href={c.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary hover:underline"
                >
                  {c.domain ?? c.websiteUrl}
                </a>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <Section
              title="About"
              iconName="Info"
              description="What you have noted. Sourced company research arrives in step 3.1."
            >
              <div className="px-4 py-3.5">
                {c.description ? (
                  <p className="text-[13px] leading-relaxed text-text">{c.description}</p>
                ) : (
                  <p className="text-xs text-text-muted">Nothing noted yet.</p>
                )}
              </div>
            </Section>

            <Section title="Roles" iconName="Briefcase" meta={String(c.opportunities.length)}>
              {c.opportunities.length === 0 ? (
                <EmptyState
                  iconName="Briefcase"
                  title="No roles tracked here."
                  description="Add an application and the role shows up here."
                />
              ) : (
                c.opportunities.map((o) => (
                  <SectionRow key={o.id}>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-text">{o.title}</p>
                      <p className="text-xs text-text-secondary">
                        {[o.type.toLowerCase().replace(/_/g, ' '), o.location]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    {o.applications[0] ? (
                      <Link
                        href={`/applications/${o.applications[0].id}`}
                        className="flex items-center gap-2"
                      >
                        <StatusBadge status={STAGE_LABELS[o.applications[0].stage]} />
                      </Link>
                    ) : (
                      <span className="text-xs text-text-muted">Not applied</span>
                    )}
                  </SectionRow>
                ))
              )}
            </Section>

            <Section title="Contacts" iconName="Users" meta={String(c.contacts.length)}>
              {c.contacts.length === 0 ? (
                <EmptyState
                  iconName="Users"
                  title="No contacts yet."
                  description="People you have spoken to or plan to write to will be listed here."
                />
              ) : (
                c.contacts.map((p) => (
                  <SectionRow key={p.id}>
                    <span className="text-[13px] font-medium text-text">{p.name}</span>
                    <span className="text-xs text-text-secondary">
                      {[p.role, p.email].filter(Boolean).join(' · ')}
                    </span>
                  </SectionRow>
                ))
              )}
            </Section>

            <Section
              title="Why you fit"
              iconName="Target"
              description="Strengths and gaps, with the evidence behind each. Arrives with the fit engine in step 3.2."
            >
              <EmptyState
                iconName="Target"
                title="Fit analysis is not run yet."
                description="When it is, you will see what in your profile matches this role, and where the gaps are."
              />
            </Section>
          </div>
        </>
      )}
    </DataState>
  );
}
