'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CalendarClock, Plus } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime, formatDuration } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionRow, SectionStack } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { Metric } from '@/components/shared/metric';
import { Skeleton, SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { Badge } from '@/components/ui/badge';
import { NewPlanDialog, type NewPlanTarget } from './new-plan-dialog';
import { TopicBar } from './topic-bar';
import { STATUS_LABELS, type Hub, type Plan, type UpcomingInterview } from './types';

/**
 * The Preparation Hub (UI 26): how ready you are overall, a bar per kind of topic, what is
 * coming up and what to prepare first for it, and the plans you are working on.
 *
 * Every figure comes from study time actually logged (FR-054), so a bar that is full means the
 * hours were put in, not that a box was ticked.
 */
export function PreparationHub(): React.ReactElement {
  const hub = useApiResource<Hub>('/preparation');
  const [starting, setStarting] = React.useState<NewPlanTarget | null>(null);

  return (
    <>
      <PageHeader
        title="Preparation"
        subtitle="Build the skills you actually need for your upcoming opportunities."
        actions={
          <Button size="sm" variant="primary" onClick={() => setStarting({})}>
            <Plus className="size-3.5" aria-hidden />
            New plan
          </Button>
        }
      />

      <DataState
        status={hub.status}
        data={hub.data}
        loading={<HubSkeleton />}
        error={{ onRetry: hub.reload }}
        empty={{ iconName: 'BookOpen', title: 'Nothing here yet.', description: '' }}
      >
        {(data) => (
          <SectionStack>
            <Overall hub={data} onStart={() => setStarting({})} />
            <Upcoming items={data.upcoming} />
            <Plans plans={data.plans} onStart={() => setStarting({})} />
          </SectionStack>
        )}
      </DataState>

      <NewPlanDialog target={starting} onOpenChange={(o) => !o && setStarting(null)} />
    </>
  );
}

function Overall({ hub, onStart }: { hub: Hub; onStart: () => void }): React.ReactElement {
  return (
    <Section title="Overall preparation" iconName="Target">
      {hub.categories.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <p className="text-[13px] font-semibold text-text">No topics being prepared yet.</p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-text-secondary">
            Start a plan and ColdPrep tracks each topic from the time you log and the preparation
            tasks you finish.
          </p>
          <Button size="sm" variant="primary" className="mt-3" onClick={onStart}>
            Start a plan
          </Button>
        </div>
      ) : (
        <div className="grid gap-6 p-4 md:grid-cols-[11rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <Metric
              label="Overall"
              value={hub.overall}
              unit="%"
              size="lg"
              hint="Of the study time your active plans ask for"
            />
            <Metric
              label="This week"
              value={formatDuration(hub.weekMinutes)}
              hint="Studied in the last 7 days"
            />
          </div>
          <div className="grid content-start gap-x-8 gap-y-3.5 sm:grid-cols-2">
            {hub.categories.map((c) => (
              <TopicBar
                key={c.category}
                label={c.label}
                progress={c.progress}
                loggedMinutes={c.loggedMinutes}
                targetMinutes={c.targetMinutes}
              />
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}

function Upcoming({ items }: { items: UpcomingInterview[] }): React.ReactElement {
  return (
    <Section
      title="Upcoming interviews"
      iconName="CalendarClock"
      meta={items.length > 0 ? String(items.length) : undefined}
    >
      {items.length === 0 ? (
        <SectionRow>
          <p className="text-xs leading-relaxed text-text-secondary">
            No interview or assessment in the next 30 days. When one is on your calendar, what to
            prepare first appears here.
          </p>
        </SectionRow>
      ) : (
        items.map((item) => <UpcomingRow key={item.id} item={item} />)
      )}
    </Section>
  );
}

function UpcomingRow({ item }: { item: UpcomingInterview }): React.ReactElement {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function start(): Promise<void> {
    if (item.planId) {
      router.push(`/preparation/${item.planId}`);
      return;
    }
    setPending(true);
    try {
      const plan = await apiSend<Plan>('POST', '/preparation/plans', {
        roundKind: item.round,
        ...(item.application
          ? { applicationId: item.application.id }
          : item.company
            ? { companyId: item.company.id }
            : {}),
        targetDate: item.startsAt,
      });
      window.dispatchEvent(new Event('coldprep:changed'));
      router.push(`/preparation/${plan.id}`);
    } catch (e) {
      toast.error(
        e instanceof ApiRequestError ? e.message : 'Could not start that plan. Try again.',
      );
      setPending(false);
    }
  }

  return (
    <SectionRow className="flex-wrap items-start gap-y-2 py-3">
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p className="truncate text-[13px] font-semibold text-text">
          {item.company?.name ?? item.title}
        </p>
        <p className="text-xs text-text-secondary">
          {item.roundLabel} · {formatDateTime(new Date(item.startsAt))}
        </p>
        <p className="flex items-center gap-1.5 text-xs text-text-secondary">
          <CalendarClock className="size-3.5 shrink-0 text-text-muted" aria-hidden />
          <span className="font-medium text-text">{item.away}</span>
          {item.planId ? <span>· {item.progress}% ready</span> : <span>· no plan yet</span>}
        </p>
      </div>

      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5">
        <span className="eyebrow">Priority</span>
        {item.priorities.length === 0 ? (
          <p className="text-xs text-text-secondary">Everything on this plan is covered.</p>
        ) : (
          <ol className="flex flex-wrap gap-1.5">
            {item.priorities.map((p, index) => (
              <li
                key={p.category}
                className="inline-flex items-center gap-1.5 rounded-chip bg-surface-2 px-2 py-0.5 text-xs text-text"
                title={`${formatDuration(p.remainingMinutes)} still to go`}
              >
                <span className="tabular text-text-muted">{index + 1}</span>
                {p.label}
              </li>
            ))}
          </ol>
        )}
      </div>

      <Button
        size="sm"
        variant={item.planId ? 'secondary' : 'primary'}
        disabled={pending}
        onClick={() => void start()}
        aria-label={`${item.planId ? 'Open preparation' : 'Start preparation'} for ${item.company?.name ?? item.title}`}
      >
        {item.planId ? 'Open plan' : pending ? 'Starting…' : 'Start Preparation'}
        <ArrowRight className="size-3.5" aria-hidden />
      </Button>
    </SectionRow>
  );
}

function Plans({
  plans,
  onStart,
}: {
  plans: Hub['plans'];
  onStart: () => void;
}): React.ReactElement {
  return (
    <Section
      title="Your plans"
      iconName="ClipboardList"
      meta={plans.length > 0 ? String(plans.length) : undefined}
    >
      {plans.length === 0 ? (
        <SectionRow>
          <p className="flex-1 text-xs leading-relaxed text-text-secondary">
            A plan can be for one company, one role or one kind of round.
          </p>
          <Button size="sm" variant="secondary" onClick={onStart}>
            Start a plan
          </Button>
        </SectionRow>
      ) : (
        plans.map((p) => (
          <SectionRow key={p.id} interactive className="p-0">
            <Link
              href={`/preparation/${p.id}`}
              className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-text">
                  {p.title}
                  {p.isDemo ? (
                    <Badge appearance="outline" className="ml-2">
                      Demo
                    </Badge>
                  ) : null}
                </p>
                <p className="truncate text-xs text-text-secondary">
                  {p.topics} topics
                  {p.status !== 'ACTIVE' ? ` · ${STATUS_LABELS[p.status]}` : ''}
                </p>
              </div>
              <span className="tabular w-10 shrink-0 text-right text-[13px] font-semibold text-text">
                {p.progress}%
              </span>
              <StatusBadge
                compact
                status={{
                  label: STATUS_LABELS[p.status],
                  icon:
                    p.status === 'ACTIVE'
                      ? 'CircleDot'
                      : p.status === 'COMPLETED'
                        ? 'CheckCircle2'
                        : 'Minus',
                  tone:
                    p.status === 'ACTIVE'
                      ? 'info'
                      : p.status === 'COMPLETED'
                        ? 'success'
                        : 'neutral',
                }}
              />
            </Link>
          </SectionRow>
        ))
      )}
    </Section>
  );
}

function HubSkeleton(): React.ReactElement {
  return (
    <SectionStack>
      <div className="rounded-card border border-border bg-surface p-4">
        <div className="grid gap-6 md:grid-cols-[11rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-8 w-20" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        </div>
      </div>
      <div className="rounded-card border border-border bg-surface">
        <SkeletonRows rows={2} withAvatar={false} />
      </div>
    </SectionStack>
  );
}
