'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Metric, MetricStrip } from '@/components/shared/metric';
import { DataState } from '@/components/shared/data-state';
import { SkeletonMetrics, SkeletonRows } from '@/components/shared/skeleton';
import type { CompanyListRow } from '@/components/applications/types';
import { AddDriveDialog } from './add-drive-dialog';
import { DrivesTable } from './drives-table';
import type { CampusSummary, DriveListItem } from './types';

type Scope = 'upcoming' | 'all';

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'all', label: 'All drives' },
];

/**
 * On-Campus (UI §15): every company visiting campus, the counts that matter
 * (FR-014), and the drives you still have ahead of you.
 *
 * Counts come from the server, derived from stage results, events and the
 * application history, so they reconcile with the dashboard funnel.
 */
export function OnCampusPage(): React.ReactElement {
  const [scope, setScope] = React.useState<Scope>('upcoming');
  const [adding, setAdding] = React.useState(false);

  const summary = useApiResource<CampusSummary>('/campus/summary');
  const drives = useApiResource<DriveListItem[]>(`/campus/drives?scope=${scope}`);
  const companies = useApiResource<CompanyListRow[]>('/companies');

  const counts = summary.data;

  return (
    <>
      <PageHeader
        title="On-Campus"
        subtitle="Track every company visiting your campus."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            Add drive
          </Button>
        }
      />

      <div className="mb-4" role="region" aria-label="Campus summary">
        {counts ? (
          <MetricStrip columns={4}>
            <Metric label="Companies" value={counts.opportunities} hint="drives you are tracking" />
            <Metric
              label="OAs"
              value={counts.oasReceived}
              hint={`${counts.oasAttempted} attempted · ${counts.oasCleared} cleared`}
            />
            <Metric label="Interviews" value={counts.interviews} hint="drives reaching one" />
            <Metric label="Offers" value={counts.offers} hint="still in force" />
          </MetricStrip>
        ) : summary.status === 'error' ? (
          <p className="rounded-card border border-border bg-surface px-4 py-3 text-xs text-text-secondary">
            The counts did not load.{' '}
            <button
              type="button"
              onClick={summary.reload}
              className="font-medium text-primary underline"
            >
              Try again
            </button>
          </p>
        ) : (
          <SkeletonMetrics count={4} />
        )}
      </div>

      <Section
        title={scope === 'upcoming' ? 'Upcoming drives' : 'All drives'}
        iconName="School"
        meta={drives.data ? String(drives.data.length) : undefined}
        action={
          <div
            role="group"
            aria-label="Which drives"
            className="flex rounded-control border border-border p-0.5"
          >
            {SCOPES.map((s) => (
              <button
                key={s.value}
                type="button"
                aria-pressed={scope === s.value}
                onClick={() => setScope(s.value)}
                className={cn(
                  'transition-ui rounded-[6px] px-2.5 py-1 text-xs',
                  scope === s.value
                    ? 'bg-accent-surface font-medium text-text'
                    : 'text-text-secondary hover:text-text',
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        }
      >
        <DataState
          status={drives.status}
          data={drives.data}
          loading={<SkeletonRows rows={5} />}
          empty={
            scope === 'upcoming'
              ? {
                  iconName: 'School',
                  title: 'No drives ahead of you.',
                  description:
                    'When your placement cell announces a company, add it here and see at once whether you are eligible.',
                  action: { label: 'Add a drive', onClick: () => setAdding(true) },
                  secondaryAction: { label: 'See all drives', onClick: () => setScope('all') },
                }
              : {
                  iconName: 'School',
                  title: 'No campus drives yet.',
                  description:
                    'Add the companies visiting your campus to track registration, rounds and results in one place.',
                  action: { label: 'Add your first drive', onClick: () => setAdding(true) },
                }
          }
          error={{ message: drives.error?.message, onRetry: drives.reload }}
        >
          {(rows) => <DrivesTable drives={rows} />}
        </DataState>
      </Section>

      <AddDriveDialog
        open={adding}
        onOpenChange={setAdding}
        companies={companies.data ?? []}
        onCreated={() => window.dispatchEvent(new Event('coldprep:changed'))}
      />
    </>
  );
}
