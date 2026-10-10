'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { Input } from '@/components/ui/input';
import { DataState } from '@/components/shared/data-state';
import { Metric, MetricStrip } from '@/components/shared/metric';
import { SkeletonChart, SkeletonMetrics } from '@/components/shared/skeleton';
import {
  ActivityChart,
  BreakdownBars,
  ChannelCompare,
  FunnelBars,
  OaStats,
  PreparationChart,
} from './charts';
import { deltaPoints, percent, type OverviewData, type Rate } from './types';

type Channel = 'ALL' | 'ON_CAMPUS' | 'OFF_CAMPUS';

const PERIODS: { value: string; label: string }[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];

const CHANNELS: { value: Channel; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ON_CAMPUS', label: 'On-campus' },
  { value: 'OFF_CAMPUS', label: 'Off-campus' },
];

const selectClass =
  'h-9 rounded-control border border-border bg-surface px-2 text-[13px] text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/**
 * Placement Analytics (UI §28, §29, FR-070 to FR-074): a period and filters, the four
 * headline numbers, and a handful of charts that each answer one question, then what
 * the data is telling you.
 *
 * Everything is calculated from the student's own records, and the page says so
 * (FR-073): nothing here is a model's estimate.
 */
export function AnalyticsPage(): React.ReactElement {
  const [period, setPeriod] = React.useState('30d');
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [channel, setChannel] = React.useState<Channel>('ALL');
  const [companyId, setCompanyId] = React.useState('');
  const [role, setRole] = React.useState('');
  const deferredRole = React.useDeferredValue(role);

  const path = React.useMemo(() => {
    const q = new URLSearchParams({ period, channel });
    if (period === 'custom') {
      if (from) q.set('from', from);
      if (to) q.set('to', to);
    }
    if (companyId) q.set('companyId', companyId);
    if (deferredRole.trim()) q.set('role', deferredRole.trim());
    return `/analytics/overview?${q.toString()}`;
  }, [period, from, to, channel, companyId, deferredRole]);

  const overview = useApiResource<OverviewData>(path);
  // The previous answer stays in place while a new one loads, so the filters do not vanish.
  const companies = overview.data?.companies ?? [];

  return (
    <>
      <PageHeader
        title="Placement Analytics"
        subtitle="Where your applications actually go, and what the numbers say."
        actions={
          <Link
            href="/analytics/review"
            className="text-[13px] text-link underline underline-offset-2"
          >
            Weekly review
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <label className="sr-only" htmlFor="an-period">
          Period
        </label>
        <select
          id="an-period"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          className={selectClass}
        >
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        {period === 'custom' ? (
          <>
            <label className="sr-only" htmlFor="an-from">
              From
            </label>
            <Input
              id="an-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 w-40 text-[13px]"
            />
            <span className="text-xs text-text-muted">to</span>
            <label className="sr-only" htmlFor="an-to">
              To
            </label>
            <Input
              id="an-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 w-40 text-[13px]"
            />
          </>
        ) : null}

        <div
          role="group"
          aria-label="Channel"
          className="flex rounded-control border border-border p-0.5"
        >
          {CHANNELS.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={channel === c.value}
              onClick={() => setChannel(c.value)}
              className={cn(
                'transition-ui rounded-[6px] px-2.5 py-1 text-xs',
                channel === c.value
                  ? 'bg-accent-surface font-medium text-text'
                  : 'text-text-secondary hover:text-text',
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        <label className="sr-only" htmlFor="an-company">
          Company
        </label>
        <select
          id="an-company"
          value={companyId}
          onChange={(e) => setCompanyId(e.target.value)}
          className={selectClass}
        >
          <option value="">All companies</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="an-role">
          Role
        </label>
        <Input
          id="an-role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="Role contains..."
          className="h-9 w-44 text-[13px]"
        />
      </div>

      <DataState
        status={overview.status}
        data={overview.data ? { overview: overview.data } : null}
        loading={
          <div className="flex flex-col gap-4">
            <SkeletonMetrics count={4} />
            <SkeletonChart />
          </div>
        }
        empty={{ iconName: 'ChartNoAxesColumn', title: '', description: '' }}
        error={{ message: overview.error?.message, onRetry: overview.reload }}
      >
        {({ overview: data }) => <Body data={data} />}
      </DataState>
    </>
  );
}

function Body({ data }: { data: OverviewData }): React.ReactElement {
  const m = data.metrics;
  const hint = (rate: Rate, before?: Rate | null): string => {
    const base =
      rate.denominator === 0 ? 'nothing sent yet' : `${rate.numerator} of ${rate.denominator}`;
    const d = deltaPoints(rate, before);
    return d === null || d === 0
      ? base
      : `${base} · ${d > 0 ? 'up' : 'down'} ${Math.abs(d)} points on the period before`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div role="region" aria-label="Headline numbers">
        <MetricStrip columns={4}>
          <Metric
            label="Applications"
            value={m.applied}
            hint={
              data.previous
                ? `${data.previous.applied} in the period before`
                : 'sent in this period'
            }
          />
          <Metric
            label="Response rate"
            value={percent(m.responseRate)}
            unit={m.responseRate.value === null ? undefined : '%'}
            hint={hint(m.responseRate, data.previous?.responseRate)}
          />
          <Metric
            label="Interview rate"
            value={percent(m.interviewRate)}
            unit={m.interviewRate.value === null ? undefined : '%'}
            hint={hint(m.interviewRate, data.previous?.interviewRate)}
          />
          <Metric
            label="Offer rate"
            value={percent(m.offerRate)}
            unit={m.offerRate.value === null ? undefined : '%'}
            hint={hint(m.offerRate, data.previous?.offerRate)}
          />
        </MetricStrip>
        <p className="mt-2 text-xs text-text-muted">
          Calculated from the applications you sent in this period and how far each one got.
          Everything here is from your own records; nothing is estimated by a model. Archived
          applications are included.
        </p>
      </div>

      <Conversion metrics={m} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ActivityChart data={data.activity} />
        <FunnelBars funnel={data.funnel} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChannelCompare channels={data.channels} />
        <OaStats oa={data.oa} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownBars
          title="Response rate by company"
          question="Which companies answer you?"
          rows={data.byCompany}
        />
        <BreakdownBars
          title="Response rate by role type"
          question="Which kinds of role get answered?"
          rows={data.byType}
        />
      </div>

      <PreparationChart weeks={data.preparation} />

      <Insights insights={data.insights} />
    </div>
  );
}

/** FR-070: the three step-to-step conversion rates, stated on their own. */
function Conversion({ metrics }: { metrics: OverviewData['metrics'] }): React.ReactElement {
  const rows: { label: string; rate: Rate }[] = [
    { label: 'Application to response', rate: metrics.applicationToResponse },
    { label: 'Response to interview', rate: metrics.responseToInterview },
    { label: 'Interview to offer', rate: metrics.interviewToOffer },
  ];
  return (
    <Section
      title="Conversion"
      iconName="Route"
      description="Of those that reach one step, how many reach the next."
    >
      <ul className="grid divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {rows.map(({ label, rate }) => (
          <li
            key={label}
            className="flex items-baseline justify-between gap-3 px-4 py-3 sm:flex-col sm:items-start sm:gap-1"
          >
            <span className="text-xs text-text-secondary">{label}</span>
            <span className="tabular text-[13px] text-text">
              <span className="text-[18px] font-bold">{percent(rate)}</span>
              {rate.value === null ? '' : '%'}
              <span className="ml-2 text-xs text-text-muted">
                {rate.denominator === 0
                  ? 'nothing to measure yet'
                  : `${rate.numerator} of ${rate.denominator}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** UI §29: observations the data supports, each with the figures it rests on. */
function Insights({ insights }: { insights: OverviewData['insights'] }): React.ReactElement {
  return (
    <Section
      title="What your data is telling you"
      iconName="Telescope"
      description="Observations computed from your own records. Each shows what it rests on."
    >
      <ul>
        {insights.map((insight) => (
          <li
            key={insight.id}
            className="flex items-start gap-3 border-b border-border-subtle px-4 py-3 last:border-b-0"
          >
            {insight.id === 'not-enough-data' ? (
              <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
            ) : insight.id === 'biggest-drop' || insight.id === 'stalled-at-assessment' ? (
              <ArrowDownRight className="mt-0.5 size-4 shrink-0 text-tone-warning" aria-hidden />
            ) : (
              <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-tone-progress" aria-hidden />
            )}
            <div className="min-w-0">
              <p className="text-[13px] leading-relaxed text-text">{insight.text}</p>
              <p className="mt-0.5 text-xs text-text-muted">{insight.evidence}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
