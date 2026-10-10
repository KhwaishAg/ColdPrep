'use client';

import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CHANNEL_LABELS, type FunnelRow } from '@coldprep/shared';
import { Section } from '@/components/layout/section';
import { Metric } from '@/components/shared/metric';
import { ProgressBar } from '@/components/shared/metric';
import { StatusBadge } from '@/components/shared/status-badge';
import { percent, type BreakdownRow, type OverviewData } from './types';

/**
 * A chart and the question it answers (UI §28: "every chart must answer a useful
 * question"). The same numbers are also written out as a table for assistive
 * technology, because a chart on its own tells a screen reader nothing and a
 * colour tells nobody anything (UI §46). The table sits in a `relative` box so its
 * visually hidden text cannot escape the card and stretch the page.
 */
export function ChartFrame({
  title,
  question,
  iconName,
  meta,
  children,
  table,
  className,
}: {
  title: string;
  question: string;
  iconName: string;
  meta?: string;
  children: React.ReactNode;
  table: { columns: string[]; rows: (string | number)[][] };
  className?: string;
}): React.ReactElement {
  return (
    <Section
      title={title}
      iconName={iconName}
      description={question}
      meta={meta}
      className={className}
    >
      <figure className="p-4">
        {children}
        <div className="relative">
          <table className="sr-only">
            <caption>{title}</caption>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </figure>
    </Section>
  );
}

const AXIS = { fontSize: 11, fill: 'var(--text-muted)' } as const;

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(iso));
}

const TOOLTIP = {
  contentStyle: {
    background: 'var(--surface-overlay)',
    border: '1px solid var(--border)',
    borderRadius: 10,
    fontSize: 12,
    color: 'var(--text)',
  },
  labelStyle: { color: 'var(--text-secondary)' },
} as const;

/** Application activity (UI §28): sent, replied and interviews, over time. */
export function ActivityChart({ data }: { data: OverviewData['activity'] }): React.ReactElement {
  const rows = data.points.map((p) => ({ ...p, label: shortDate(p.start) }));
  const total = data.points.reduce((n, p) => n + p.applied, 0);
  return (
    <ChartFrame
      title="Application activity"
      iconName="ChartNoAxesColumn"
      question={`How much you sent, and how much came back, ${data.bucket === 'day' ? 'each day' : 'each week'}.`}
      meta={`${total} sent`}
      table={{
        columns: [
          data.bucket === 'day' ? 'Day' : 'Week starting',
          'Applications sent',
          'Responses',
          'Interviews',
        ],
        rows: rows.map((r) => [r.label, r.applied, r.responses, r.interviews]),
      }}
    >
      <div className="h-64 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart
            accessibilityLayer={false}
            data={rows}
            margin={{ top: 8, right: 12, bottom: 0, left: -20 }}
          >
            <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
            <Tooltip {...TOOLTIP} />
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
            {/* Lines differ by dash and marker as well as colour, so none depends on colour alone. */}
            <Line
              type="monotone"
              dataKey="applied"
              name="Sent"
              stroke="var(--primary)"
              strokeWidth={2}
              dot={{ r: 2.5 }}
            />
            <Line
              type="monotone"
              dataKey="responses"
              name="Responses"
              stroke="var(--tone-assessment)"
              strokeWidth={2}
              strokeDasharray="6 3"
              dot={{ r: 2.5 }}
            />
            <Line
              type="monotone"
              dataKey="interviews"
              name="Interviews"
              stroke="var(--tone-interview)"
              strokeWidth={2}
              strokeDasharray="2 3"
              dot={{ r: 2.5 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}

/** The placement funnel (UI §28): how far applications get, and what share goes on at each step. */
export function FunnelBars({ funnel }: { funnel: FunnelRow[] }): React.ReactElement {
  const top = funnel[0]?.count ?? 0;
  return (
    <ChartFrame
      title="Placement funnel"
      iconName="ChartNoAxesColumn"
      question="How far do the applications you sent actually get?"
      table={{
        columns: ['Step', 'Applications', 'Of the previous step'],
        rows: funnel.map((r) => [
          r.label,
          r.count,
          r.conversionFromPrevious === null ? '—' : `${r.conversionFromPrevious}%`,
        ]),
      }}
    >
      {top === 0 ? (
        <p className="py-8 text-center text-[13px] text-text-secondary">
          No applications sent in this period, so there is no funnel to draw yet.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {funnel.map((row) => (
            <li
              key={row.key}
              className="grid grid-cols-[6.5rem_minmax(0,1fr)_7rem] items-center gap-3"
            >
              <span className="text-[13px] text-text">{row.label}</span>
              <ProgressBar
                value={top === 0 ? 0 : (row.count / top) * 100}
                label={undefined}
                className="min-w-0"
              />
              <span className="tabular text-right text-xs text-text-secondary">
                <span className="font-semibold text-text">{row.count}</span>
                {row.conversionFromPrevious !== null
                  ? ` · ${row.conversionFromPrevious}% went on`
                  : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </ChartFrame>
  );
}

/** Response rate by company or role type, busiest first, always with "x of y". */
export function BreakdownBars({
  title,
  question,
  rows,
}: {
  title: string;
  question: string;
  rows: BreakdownRow[];
}): React.ReactElement {
  const label = (k: string) =>
    k
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/^./, (c) => c.toUpperCase());
  return (
    <ChartFrame
      title={title}
      iconName="Building2"
      question={question}
      table={{
        columns: ['Name', 'Applications', 'Responses', 'Response rate'],
        rows: rows.map((r) => [label(r.label), r.applied, r.responded, `${percent(r.response)}%`]),
      }}
    >
      {rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-text-secondary">Nothing to compare yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li
              key={r.key}
              className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_6.5rem] items-center gap-3"
            >
              <span className="truncate text-[13px] text-text">{label(r.label)}</span>
              <ProgressBar value={(r.response.value ?? 0) * 100} className="min-w-0" />
              <span className="tabular text-right text-xs text-text-secondary">
                <span className="font-semibold text-text">{percent(r.response)}%</span> ·{' '}
                {r.responded} of {r.applied}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ChartFrame>
  );
}

/** On-campus against off-campus, side by side, on the same measures. */
export function ChannelCompare({
  channels,
}: {
  channels: OverviewData['channels'];
}): React.ReactElement {
  const rows: { label: string; pick: (m: OverviewData['metrics']) => string }[] = [
    { label: 'Applications sent', pick: (m) => String(m.applied) },
    { label: 'Response rate', pick: (m) => `${percent(m.responseRate)}%` },
    { label: 'Interview rate', pick: (m) => `${percent(m.interviewRate)}%` },
    { label: 'Offer rate', pick: (m) => `${percent(m.offerRate)}%` },
  ];
  return (
    <ChartFrame
      title="On-campus vs off-campus"
      iconName="School"
      question="Which route is getting you further?"
      table={{
        columns: ['Measure', ...channels.map((c) => CHANNEL_LABELS[c.channel].label)],
        rows: rows.map((r) => [r.label, ...channels.map((c) => r.pick(c.metrics))]),
      }}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_repeat(2,minmax(0,6rem))] gap-x-3 gap-y-2 text-[13px]">
        <span />
        {channels.map((c) => (
          <StatusBadge
            key={c.channel}
            status={CHANNEL_LABELS[c.channel]}
            className="justify-self-end"
          />
        ))}
        {rows.map((r) => (
          <React.Fragment key={r.label}>
            <span className="text-text-secondary">{r.label}</span>
            {channels.map((c) => (
              <span key={c.channel} className="tabular text-right font-medium text-text">
                {r.pick(c.metrics)}
              </span>
            ))}
          </React.Fragment>
        ))}
      </div>
    </ChartFrame>
  );
}

/** Campus assessments (FR-071): received, attempted and cleared. */
export function OaStats({ oa }: { oa: OverviewData['oa'] }): React.ReactElement {
  return (
    <ChartFrame
      title="Campus assessments"
      iconName="ClipboardList"
      question="How many online assessments reached you, and how many you cleared."
      table={{
        columns: ['Measure', 'Count'],
        rows: [
          ['Received', oa.oasReceived],
          ['Attempted', oa.oasAttempted],
          ['Cleared', oa.oasCleared],
        ],
      }}
    >
      <div className="grid grid-cols-3 gap-4">
        <Metric label="Received" value={oa.oasReceived} hint="on your calendar" />
        <Metric
          label="Attempted"
          value={oa.oasAttempted}
          hint={
            oa.participation.value === null
              ? 'none received yet'
              : `${percent(oa.participation)}% of received`
          }
        />
        <Metric
          label="Cleared"
          value={oa.oasCleared}
          hint={
            oa.clearance.value === null
              ? 'none attempted yet'
              : `${percent(oa.clearance)}% of attempted`
          }
        />
      </div>
    </ChartFrame>
  );
}

/** Study time per week, and tasks finished (UI §28 "Preparation Activity"). */
export function PreparationChart({
  weeks,
}: {
  weeks: OverviewData['preparation'];
}): React.ReactElement {
  const rows = weeks.map((w) => ({ ...w, label: shortDate(w.start) }));
  const hours = rows.reduce((n, w) => n + w.hours, 0);
  return (
    <ChartFrame
      title="Preparation activity"
      iconName="BookOpen"
      question="How much time you put into preparing, week by week."
      meta={`${Math.round(hours * 10) / 10} h`}
      table={{
        columns: ['Week starting', 'Study hours', 'Tasks finished'],
        rows: rows.map((r) => [r.label, r.hours, r.tasksDone]),
      }}
    >
      {hours === 0 && rows.every((r) => r.tasksDone === 0) ? (
        <p className="py-8 text-center text-[13px] text-text-secondary">
          No study time recorded in this period. Finishing a preparation task records it.
        </p>
      ) : (
        <div className="h-56 w-full" aria-hidden>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              accessibilityLayer={false}
              data={rows}
              margin={{ top: 8, right: 12, bottom: 0, left: -20 }}
            >
              <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                minTickGap={16}
              />
              <YAxis allowDecimals tick={AXIS} tickLine={false} axisLine={false} />
              <Tooltip {...TOOLTIP} cursor={{ fill: 'var(--surface-hover)' }} />
              <Bar
                dataKey="hours"
                name="Study hours"
                fill="var(--tone-progress)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartFrame>
  );
}
