'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Plus } from 'lucide-react';
import { roundKindFor, type ApplicationStage } from '@coldprep/shared';
import { useApiResource, type ApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { Skeleton, SkeletonRows } from '@/components/shared/skeleton';
import { Checklist } from './checklist';
import { NewPlanDialog, type NewPlanTarget } from './new-plan-dialog';
import { TopicBar } from './topic-bar';
import { STATUS_LABELS, type Plan } from './types';

/** Where a plan is wanted: on an application, or on a company (SRS 12.5). */
export interface PlanLink {
  applicationId?: string;
  companyId?: string;
  /** Used to start a plan for the right kind of round. */
  stage?: ApplicationStage | null;
}

export function usePlansFor(link: PlanLink): ApiResource<Plan[]> {
  const query = link.applicationId
    ? `applicationId=${encodeURIComponent(link.applicationId)}`
    : link.companyId
      ? `companyId=${encodeURIComponent(link.companyId)}`
      : null;
  return useApiResource<Plan[]>(query ? `/preparation/for?${query}` : null);
}

const startTarget = (link: PlanLink): NewPlanTarget => ({
  applicationId: link.applicationId,
  companyId: link.applicationId ? undefined : link.companyId,
  round: roundKindFor({ stage: link.stage ?? null }),
});

/**
 * The plans for one application or company, with a bar per kind of topic (UI 16, UI 21).
 * Each plan links to its own page, where the topics are, and where time is logged.
 */
export function PlansSection({
  link,
  plans,
}: {
  link: PlanLink;
  plans: ApiResource<Plan[]>;
}): React.ReactElement {
  const [starting, setStarting] = React.useState<NewPlanTarget | null>(null);
  const start = (): void => setStarting(startTarget(link));

  return (
    <>
      <Section
        title="Preparation"
        iconName="BookOpen"
        action={
          <Button size="sm" variant="secondary" onClick={start}>
            <Plus className="size-3.5" aria-hidden />
            New plan
          </Button>
        }
      >
        <DataState
          status={plans.status}
          data={plans.data}
          loading={<SkeletonRows rows={2} withAvatar={false} />}
          error={{ onRetry: plans.reload }}
          empty={{
            iconName: 'BookOpen',
            title: 'No preparation plan yet.',
            description:
              'A plan lists the topics to cover, and fills in as you log study time or finish preparation tasks.',
            action: { label: 'Start a plan', onClick: start },
          }}
        >
          {(list) => list.map((plan) => <PlanSummary key={plan.id} plan={plan} />)}
        </DataState>
      </Section>
      <NewPlanDialog target={starting} onOpenChange={(o) => !o && setStarting(null)} />
    </>
  );
}

function PlanSummary({ plan }: { plan: Plan }): React.ReactElement {
  return (
    <div className="flex flex-col gap-3 border-b border-border-subtle px-4 py-3.5 last:border-b-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link
            href={`/preparation/${plan.id}`}
            className="text-[13px] font-semibold text-text hover:underline"
          >
            {plan.title}
          </Link>
          <p className="mt-0.5 text-xs text-text-secondary">
            {plan.progress}% ready
            {plan.status !== 'ACTIVE' ? ` · ${STATUS_LABELS[plan.status]}` : ''}
            {plan.targetDate ? ` · by ${formatDate(new Date(plan.targetDate))}` : ''}
          </p>
        </div>
        <Button asChild size="sm" variant="ghost">
          <Link href={`/preparation/${plan.id}`}>
            Open
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {plan.categories.map((c) => (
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
  );
}

/**
 * The checklist of the plan being worked on for this application or company (UI 16). If there
 * are several plans the checklist is the first, which is the one started most recently among
 * those still active.
 */
export function ChecklistSection({ plans }: { plans: ApiResource<Plan[]> }): React.ReactElement {
  const plan = plans.data?.find((p) => p.status === 'ACTIVE') ?? plans.data?.[0] ?? null;
  return (
    <Section
      title="Preparation checklist"
      iconName="CheckSquare"
      meta={
        plan
          ? `${plan.checklist.filter((c) => c.isDone).length}/${plan.checklist.length}`
          : undefined
      }
    >
      {plans.status === 'loading' ? (
        <div className="flex flex-col gap-2.5 px-4 py-3.5">
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-3 w-44" />
        </div>
      ) : !plan ? (
        <SectionRow>
          <p className="text-xs leading-relaxed text-text-secondary">
            Start a plan and its checklist appears here, with what to do before the day.
          </p>
        </SectionRow>
      ) : (
        <Checklist planId={plan.id} items={plan.checklist} onChanged={plans.reload} />
      )}
    </Section>
  );
}
