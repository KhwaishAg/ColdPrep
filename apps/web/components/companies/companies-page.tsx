'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Link2, Plus, Search } from 'lucide-react';
import { companySchema } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { useEntityForm } from '@/lib/use-entity-form';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import type { CompanyListRow } from '@/components/applications/types';
import { IngestDialog } from '@/components/ingestion/ingest-dialog';

/** Companies you are tracking (UI §19 entry point). */
export function CompaniesPage(): React.ReactElement {
  const [search, setSearch] = React.useState('');
  const deferred = React.useDeferredValue(search);
  const companies = useApiResource<CompanyListRow[]>(
    `/companies${deferred.trim() ? `?search=${encodeURIComponent(deferred.trim())}` : ''}`,
  );
  const [adding, setAdding] = React.useState(false);
  const [reading, setReading] = React.useState(false);

  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Companies you are tracking, with research and how well you fit."
        actions={
          <>
            <Button variant="secondary" onClick={() => setReading(true)}>
              <Link2 className="size-4" aria-hidden />
              Add from a link
            </Button>
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              Add company
            </Button>
          </>
        }
      />
      <Section
        title="All companies"
        iconName="Building2"
        meta={companies.data ? String(companies.data.length) : undefined}
      >
        <div className="border-b border-border px-4 py-2.5">
          <div className="relative w-full sm:w-64">
            <Search
              className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-text-muted"
              aria-hidden
            />
            <Input
              aria-label="Search companies"
              placeholder="Search companies"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
        <DataState
          status={companies.status}
          data={companies.data}
          loading={<SkeletonRows rows={5} />}
          empty={
            search.trim()
              ? {
                  iconName: 'Search',
                  title: 'No company matches that.',
                  description: 'Check the spelling, or add it as a new company.',
                }
              : {
                  iconName: 'Building2',
                  title: 'No companies yet.',
                  description:
                    'Add one you are interested in, and ColdPrep keeps its roles, contacts and notes together.',
                  action: { label: 'Add a company', onClick: () => setAdding(true) },
                }
          }
          error={{ message: companies.error?.message, onRetry: companies.reload }}
        >
          {(rows) => (
            <ul>
              {rows.map((c) => (
                <li key={c.id} className="border-b border-border-subtle last:border-b-0">
                  <Link
                    href={`/companies/${c.id}`}
                    className="transition-ui flex items-center gap-3 px-4 py-3 hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <CompanyAvatar name={c.name} logoUrl={c.logoUrl} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-text">
                        {c.name}
                        {c.isDemo ? (
                          <Badge appearance="outline" className="ml-2">
                            Demo
                          </Badge>
                        ) : null}
                      </p>
                      <p className="text-xs text-text-secondary">
                        {[c.industry, c.headquarters].filter(Boolean).join(' · ') ||
                          c.domain ||
                          'No details yet'}
                      </p>
                    </div>
                    <span className="tabular text-xs text-text-muted">
                      {c._count.opportunities} {c._count.opportunities === 1 ? 'role' : 'roles'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DataState>
      </Section>
      <AddCompanyDialog open={adding} onOpenChange={setAdding} onCreated={companies.reload} />
      <IngestDialog open={reading} onOpenChange={setReading} onFinished={companies.reload} />
    </>
  );
}

function AddCompanyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}): React.ReactElement | null {
  return open ? <CompanyForm onOpenChange={onOpenChange} onCreated={onCreated} /> : null;
}

function CompanyForm({
  onOpenChange,
  onCreated,
}: {
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}): React.ReactElement {
  const router = useRouter();
  const [existing, setExisting] = React.useState<string | null>(null);

  const f = useEntityForm({
    schema: companySchema,
    defaults: { name: '', domain: '', industry: '', description: '' },
    build: (v) => ({ ...v }),
    onSave: async (value) => {
      try {
        await apiSend('POST', '/companies', value);
      } catch (error) {
        // Duplicate domain: offer the one that already exists instead of just refusing.
        const id =
          error instanceof ApiRequestError ? error.body?.details?.existingId?.[0] : undefined;
        if (id) setExisting(id);
        throw error;
      }
    },
    onDone: () => {
      toast.success('Company added');
      onCreated();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Add a company"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
      submitLabel="Add company"
    >
      {existing ? (
        <p className="text-xs text-text-secondary">
          Already tracked.{' '}
          <button
            type="button"
            onClick={() => router.push(`/companies/${existing}`)}
            className="font-medium text-link underline underline-offset-2"
          >
            Open it
          </button>
        </p>
      ) : null}
      <FormField label="Name" htmlFor="c-name" error={f.errors.name?.message}>
        <Input id="c-name" autoFocus {...f.register('name')} />
      </FormField>
      <FormField
        label="Website"
        htmlFor="c-domain"
        hint="Stops the same company being added twice."
        error={f.errors.domain?.message}
      >
        <Input id="c-domain" placeholder="stripe.com" {...f.register('domain')} />
      </FormField>
      <FormField label="Industry" htmlFor="c-ind" error={f.errors.industry?.message}>
        <Input id="c-ind" {...f.register('industry')} />
      </FormField>
      <FormField label="Notes" htmlFor="c-desc" error={f.errors.description?.message}>
        <Textarea id="c-desc" {...f.register('description')} />
      </FormField>
    </FormDialog>
  );
}
