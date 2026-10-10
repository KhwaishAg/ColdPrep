'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarCheck } from 'lucide-react';
import { hoursAndMinutes, type WeeklyReview } from '@coldprep/shared';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { Metric } from '@/components/shared/metric';
import { SkeletonMetrics, SkeletonRows } from '@/components/shared/skeleton';

type ReviewData = WeeklyReview & { from: string; to: string };

/**
 * The last seven days in plain numbers, against the seven before, and up to three things to
 * do next. It is counted from your own records; nothing in it is a prediction or a score.
 */
export function WeeklyReviewPage(): React.ReactElement {
  const review = useApiResource<ReviewData>('/analytics/weekly-review');

  return (
    <>
      <PageHeader
        title="Weekly review"
        subtitle={
          review.data
            ? `${formatDate(new Date(review.data.from))} to ${formatDate(new Date(review.data.to))}, against the seven days before.`
            : 'The last seven days, in plain numbers.'
        }
        actions={
          <Link href="/analytics" className="text-[13px] text-link underline underline-offset-2">
            Placement analytics
          </Link>
        }
      />

      <DataState
        status={review.status}
        data={review.data ? { review: review.data } : null}
        loading={
          <div className="flex flex-col gap-4">
            <SkeletonMetrics count={4} />
            <SkeletonRows rows={3} />
          </div>
        }
        empty={{ iconName: 'CalendarCheck', title: '', description: '' }}
        error={{ message: review.error?.message, onRetry: review.reload }}
      >
        {({ review: data }) => <Body data={data} />}
      </DataState>
    </>
  );
}

function Body({ data }: { data: ReviewData }): React.ReactElement {
  return (
    <div className="flex flex-col gap-4">
      {data.quiet ? (
        <p className="rounded-card border border-border bg-surface px-4 py-3 text-[13px] text-text-secondary">
          Nothing was recorded in the last seven days. Add an application, log a study session or
          send an email and it will show up here.
        </p>
      ) : null}

      <Section title="The week in numbers" iconName="ChartNoAxesColumn">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-5 p-4 md:grid-cols-4">
          {data.metrics.map((m) => (
            <li key={m.key}>
              <Metric
                label={m.label}
                value={m.unit === 'minutes' ? hoursAndMinutes(m.value) : m.value}
                hint={m.change}
              />
            </li>
          ))}
        </ul>
      </Section>

      {data.observations.length > 0 ? (
        <Section title="What the numbers say" iconName="ListChecks">
          <ul className="flex flex-col gap-2 p-4">
            {data.observations.map((o) => (
              <li key={o} className="text-[13px] leading-relaxed text-text">
                {o}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Next week" iconName="CalendarCheck">
        {data.nextWeek.length === 0 ? (
          <p className="flex items-center gap-2 p-4 text-[13px] text-text-secondary">
            <CalendarCheck className="size-4 text-tone-success" aria-hidden />
            Nothing is overdue, due or waiting on you. A clear week.
          </p>
        ) : (
          <ol className="divide-y divide-border-subtle">
            {data.nextWeek.map((a, i) => (
              <li key={a.id}>
                <Link
                  href={a.href as never}
                  className="transition-ui flex items-start gap-3 px-4 py-3 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span
                    aria-hidden
                    className="tabular mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-surface text-[11px] font-semibold text-text"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-text">{a.title}</span>
                    <span className="block text-xs text-text-secondary">{a.detail}</span>
                  </span>
                  <ArrowRight className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}
