'use client';

import * as React from 'react';
import { Plus, Search, Upload } from 'lucide-react';
import { APPLICATION_STAGES, STAGE_LABELS, type ApplicationChannel } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { ApplicationsTable } from './applications-table';
import { AddApplicationDialog } from './add-application-dialog';
import { ImportApplicationsDialog } from './import-applications-dialog';
import type { ApplicationRow, CompanyListRow } from './types';

type ChannelFilter = ApplicationChannel | 'ALL';

const CHANNEL_TABS: { value: ChannelFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ON_CAMPUS', label: 'On-campus' },
  { value: 'OFF_CAMPUS', label: 'Off-campus' },
];

/**
 * Applications CRM (UI §17, SRS §17): every application, on-campus and off, in
 * one filterable table. Filtering happens on the server, so the list stays fast
 * as it grows, and the search is debounced through `useDeferredValue`.
 */
export function ApplicationsPage(): React.ReactElement {
  const [channel, setChannel] = React.useState<ChannelFilter>('ALL');
  const [stage, setStage] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [adding, setAdding] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const deferredSearch = React.useDeferredValue(search);

  const path = React.useMemo(() => {
    const q = new URLSearchParams();
    if (channel !== 'ALL') q.set('channel', channel);
    if (stage) q.set('stage', stage);
    if (deferredSearch.trim()) q.set('search', deferredSearch.trim());
    const qs = q.toString();
    return `/applications${qs ? `?${qs}` : ''}`;
  }, [channel, stage, deferredSearch]);

  const applications = useApiResource<ApplicationRow[]>(path);
  const companies = useApiResource<CompanyListRow[]>('/companies');

  const filtered = channel !== 'ALL' || stage !== '' || deferredSearch.trim() !== '';

  return (
    <>
      <PageHeader
        title="Applications"
        subtitle={
          applications.data
            ? `${applications.data.length} ${applications.data.length === 1 ? 'application' : 'applications'}${filtered ? ' match' : ' in your pipeline'}.`
            : 'Every application, on-campus and off, in one list.'
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => setImporting(true)}>
              <Upload className="size-4" aria-hidden />
              Import
            </Button>
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              Add application
            </Button>
          </>
        }
      />

      <Section title="All applications" iconName="Briefcase">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <div
            role="group"
            aria-label="Channel"
            className="flex rounded-control border border-border p-0.5"
          >
            {CHANNEL_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                aria-pressed={channel === tab.value}
                onClick={() => setChannel(tab.value)}
                className={cn(
                  'transition-ui rounded-[6px] px-2.5 py-1 text-xs',
                  channel === tab.value
                    ? 'bg-accent-surface font-medium text-text'
                    : 'text-text-secondary hover:text-text',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Stage"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="h-8 rounded-control border border-border bg-surface px-2 text-xs text-text"
          >
            <option value="">Any stage</option>
            {APPLICATION_STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s].label}
              </option>
            ))}
          </select>

          <div className="relative ml-auto w-full sm:w-56">
            <Search
              className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-text-muted"
              aria-hidden
            />
            <Input
              aria-label="Search applications"
              placeholder="Search company or role"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        <DataState
          status={applications.status}
          data={applications.data}
          loading={<SkeletonRows rows={6} />}
          empty={
            filtered
              ? {
                  iconName: 'Search',
                  title: 'Nothing matches those filters.',
                  description: 'Try a different stage or clear the search.',
                }
              : {
                  iconName: 'Briefcase',
                  title: 'No applications yet.',
                  description: 'Your placement pipeline starts here.',
                  action: { label: 'Add your first application', onClick: () => setAdding(true) },
                }
          }
          error={{ message: applications.error?.message, onRetry: applications.reload }}
        >
          {(rows) => <ApplicationsTable rows={rows} />}
        </DataState>
      </Section>

      <ImportApplicationsDialog
        open={importing}
        onOpenChange={setImporting}
        onImported={() => {
          applications.reload();
          companies.reload();
        }}
      />

      <AddApplicationDialog
        open={adding}
        onOpenChange={setAdding}
        companies={companies.data ?? []}
        onCreated={() => {
          applications.reload();
          companies.reload();
        }}
      />
    </>
  );
}
