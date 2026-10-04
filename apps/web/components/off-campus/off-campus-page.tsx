'use client';

import * as React from 'react';
import Link from 'next/link';
import * as Tabs from '@radix-ui/react-tabs';
import { Plus, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { DataState } from '@/components/shared/data-state';
import { EmptyState } from '@/components/shared/empty-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { AddApplicationDialog } from '@/components/applications/add-application-dialog';
import { PipelineBoard } from '@/components/applications/pipeline-board';
import { IngestDialog } from '@/components/ingestion/ingest-dialog';
import type { ApplicationRow, CompanyListRow } from '@/components/applications/types';

const TABS = ['pipeline', 'companies', 'contacts', 'outreach'] as const;

interface ContactRow {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  company: { id: string; name: string; logoUrl: string | null };
}

/**
 * Off-Campus (UI 17): Pipeline, Companies, Contacts and Outreach, with
 * "+ Add Opportunity" and "Find Companies" at the top.
 *
 * Find Companies adds a company from a link or pasted text (step 3.1): ColdPrep
 * has no search engine of its own to offer, and says where the information comes from.
 */
export function OffCampusPage(): React.ReactElement {
  const applications = useApiResource<ApplicationRow[]>('/applications?channel=OFF_CAMPUS');
  const companies = useApiResource<CompanyListRow[]>('/companies');
  const contacts = useApiResource<ContactRow[]>('/contacts');
  const [adding, setAdding] = React.useState(false);
  const [finding, setFinding] = React.useState(false);

  return (
    <>
      <PageHeader
        title="Off-Campus"
        subtitle="Companies you are reaching out to, and how each conversation is going."
        actions={
          <>
            <Button variant="secondary" onClick={() => setFinding(true)}>
              <Search className="size-4" aria-hidden />
              Find companies
            </Button>
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              Add opportunity
            </Button>
          </>
        }
      />

      <Tabs.Root defaultValue="pipeline">
        <Tabs.List
          aria-label="Off-campus sections"
          className="mb-4 flex gap-1 border-b border-border"
        >
          {TABS.map((tab) => (
            <Tabs.Trigger
              key={tab}
              value={tab}
              className={cn(
                'transition-ui -mb-px border-b-2 border-transparent px-3 py-2 text-[13px] text-text-secondary capitalize',
                'hover:text-text data-[state=active]:border-primary data-[state=active]:font-medium data-[state=active]:text-text',
                'focus-visible:outline-2 focus-visible:outline-ring',
              )}
            >
              {tab}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="pipeline">
          <DataState
            status={applications.status}
            data={applications.data}
            loading={<SkeletonRows rows={4} />}
            empty={{
              iconName: 'Globe',
              title: 'No outreach yet.',
              description: 'Find a company that matches your skills and start a conversation.',
              action: { label: 'Add an opportunity', onClick: () => setAdding(true) },
            }}
            error={{ message: applications.error?.message, onRetry: applications.reload }}
          >
            {(rows) => <PipelineBoard rows={rows} onChanged={applications.reload} />}
          </DataState>
        </Tabs.Content>

        <Tabs.Content value="companies">
          <Section
            title="Companies"
            iconName="Building2"
            action={
              <Link href="/companies" className="text-xs text-primary hover:underline">
                Open all
              </Link>
            }
          >
            <DataState
              status={companies.status}
              data={companies.data}
              loading={<SkeletonRows rows={3} />}
              empty={{
                iconName: 'Building2',
                title: 'No companies yet.',
                description: 'Add one and its roles and contacts collect here.',
              }}
              error={{ message: companies.error?.message, onRetry: companies.reload }}
            >
              {(rows) =>
                rows.map((c) => (
                  <SectionRow key={c.id} interactive>
                    <CompanyAvatar name={c.name} logoUrl={c.logoUrl} />
                    <Link
                      href={`/companies/${c.id}`}
                      className="flex-1 text-[13px] font-medium text-text hover:underline"
                    >
                      {c.name}
                    </Link>
                    <span className="tabular text-xs text-text-muted">
                      {c._count.opportunities} roles
                    </span>
                  </SectionRow>
                ))
              }
            </DataState>
          </Section>
        </Tabs.Content>

        <Tabs.Content value="contacts">
          <Section title="Contacts" iconName="Users">
            <DataState
              status={contacts.status}
              data={contacts.data}
              loading={<SkeletonRows rows={3} />}
              empty={{
                iconName: 'Users',
                title: 'No contacts yet.',
                description:
                  'Recruiters and engineers you speak to will be kept here, with the company they belong to.',
              }}
              error={{ message: contacts.error?.message, onRetry: contacts.reload }}
            >
              {(rows) =>
                rows.map((p) => (
                  <SectionRow key={p.id}>
                    <CompanyAvatar name={p.company.name} logoUrl={p.company.logoUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-text">{p.name}</p>
                      <p className="text-xs text-text-secondary">
                        {[p.role, p.company.name].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </SectionRow>
                ))
              }
            </DataState>
          </Section>
        </Tabs.Content>

        <Tabs.Content value="outreach">
          <Section title="Outreach" iconName="Mail">
            <EmptyState
              iconName="Mail"
              title="No outreach yet."
              description="Drafting and sending cold emails arrives in steps 3.3 and 4.1. Until then, track who you have contacted from the pipeline."
            />
          </Section>
        </Tabs.Content>
      </Tabs.Root>

      <IngestDialog
        open={finding}
        onOpenChange={setFinding}
        onFinished={() => {
          companies.reload();
          applications.reload();
        }}
      />

      <AddApplicationDialog
        open={adding}
        onOpenChange={setAdding}
        companies={companies.data ?? []}
        defaultChannel="OFF_CAMPUS"
        onCreated={() => {
          applications.reload();
          companies.reload();
        }}
      />
    </>
  );
}
