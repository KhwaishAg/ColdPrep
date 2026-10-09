'use client';

import * as React from 'react';
import Link from 'next/link';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  CalendarPlus,
  CheckCircle2,
  ClipboardPlus,
  Info,
  Plus,
  TriangleAlert,
  UserPlus,
} from 'lucide-react';
import {
  CALENDAR_CATEGORY_LABELS,
  type ApplicationChannel,
  type CalendarEventCategory,
  type FunnelRow,
  type Readiness,
  TARGET_ROLE_LABELS,
  humanise,
  type TargetRoleCategory,
} from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { useGreeting } from '@/lib/client-only';
import { calendarDaysUntil, countdown, formatDate, formatTime } from '@/lib/format';
import { useSession } from '@/lib/auth-client';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import { Icon } from '@/components/shared/icon';
import { DataState } from '@/components/shared/data-state';
import { Skeleton, SkeletonMetrics, SkeletonRows } from '@/components/shared/skeleton';
import { AddApplicationDialog } from '@/components/applications/add-application-dialog';
import type { CompanyListRow } from '@/components/applications/types';
import { QuickEventDialog, QuickTaskDialog } from './quick-add-dialogs';
import { SuggestedToday } from '@/components/preparation/suggested-today';
import { DashboardRecordPrompt } from '@/components/memory/record-prompt';
import { PreparationSection } from './preparation-section';
import { TodaySection } from './today-section';
import { WelcomeGate } from './welcome-gate';

interface UpcomingEvent {
  id: string;
  title: string;
  category: CalendarEventCategory;
  startsAt: string;
  application: {
    id: string;
    opportunity: { title: string; company: { id: string; name: string; logoUrl: string | null } };
  } | null;
}

interface AttentionItem {
  id: string;
  kind: 'stale' | 'event' | 'followups' | 'offer' | 'progress';
  tone: 'warning' | 'info' | 'success';
  title: string;
  href: string;
  startsAt?: string;
}

interface DashboardData {
  targetRoles: { title: string; category: string }[];
  pulse: {
    readiness: Readiness;
    counts: { applications: number; assessments: number; interviews: number; offers: number };
  };
  upcoming: UpcomingEvent[];
  attention: AttentionItem[];
}

type Quick = 'application' | 'task' | 'event' | null;

/**
 * Tells every open resource to reload. The funnel, the pulse and the upcoming list
 * all read from the same events, so refreshing only one of them after an add leaves
 * the others showing stale numbers.
 */
const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

/**
 * The dashboard (UI §9, §41). It answers four questions — what is happening,
 * what needs me, what should I do today, how am I progressing — and follows the
 * priority order of UI §41: deadlines first, then actions, then the funnel and
 * attention, with charts last. The student comes here to *act*, not to admire.
 *
 */
export function DashboardPage(): React.ReactElement {
  const dash = useApiResource<DashboardData>('/analytics/dashboard');
  const companies = useApiResource<CompanyListRow[]>('/companies');
  const [quick, setQuick] = React.useState<Quick>(null);
  const { data: session } = useSession();
  const { greeting, today } = useGreeting();
  const firstName = session?.user?.name?.split(' ')[0];

  const targets = React.useMemo(() => {
    const names = [
      ...new Set(
        (dash.data?.targetRoles ?? []).map(
          (r) => TARGET_ROLE_LABELS[r.category as TargetRoleCategory] ?? humanise(r.category),
        ),
      ),
    ];
    return names.length > 0 ? names.join(' / ') : null;
  }, [dash.data?.targetRoles]);

  return (
    <>
      <React.Suspense fallback={null}>
        <WelcomeGate />
      </React.Suspense>

      <header className="mb-5 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1>{firstName ? `${greeting}, ${firstName}` : greeting}</h1>
          <p className="mt-1 text-[13px] text-text-secondary">Your placement season at a glance.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            {targets ? (
              <>
                <p className="eyebrow">Current target</p>
                <p className="text-[13px] font-medium text-text">{targets} roles</p>
              </>
            ) : null}
            <p className="tabular text-xs text-text-muted">{today}</p>
          </div>
          <QuickAddMenu onPick={setQuick} />
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* UI §41: Upcoming deadlines come first, so they lead on a phone too. */}
        <div className="order-1 flex flex-col gap-4 lg:col-span-2">
          <UpcomingSection state={dash} onAddEvent={() => setQuick('event')} />
          <TodaySection />
          <SuggestedToday />
          <DashboardRecordPrompt />
          <FunnelSection />
        </div>
        <div className="order-2 flex flex-col gap-4">
          <PulseSection state={dash} />
          <AttentionSection state={dash} />
          <PreparationSection />
        </div>
      </div>

      <AddApplicationDialog
        open={quick === 'application'}
        onOpenChange={(o) => !o && setQuick(null)}
        companies={companies.data ?? []}
        onCreated={announceChange}
      />
      <QuickTaskDialog open={quick === 'task'} onOpenChange={(o) => !o && setQuick(null)} />
      <QuickEventDialog
        open={quick === 'event'}
        onOpenChange={(o) => !o && setQuick(null)}
        onCreated={announceChange}
      />
    </>
  );
}

/** NFR-011: add an application, a task or an event in no more than three steps. */
function QuickAddMenu({ onPick }: { onPick: (q: Quick) => void }): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const items: { key: Exclude<Quick, null>; label: string; Icon: typeof Plus }[] = [
    { key: 'application', label: 'Application', Icon: UserPlus },
    { key: 'task', label: 'Task', Icon: ClipboardPlus },
    { key: 'event', label: 'Event', Icon: CalendarPlus },
  ];

  return (
    <div className="relative">
      <Button
        variant="primary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Plus className="size-4" aria-hidden />
        Quick add
      </Button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setOpen(false)}
          />
          <ul
            role="menu"
            className="absolute right-0 z-40 mt-1.5 w-44 rounded-card border border-border bg-surface-overlay p-1 shadow-overlay"
          >
            {items.map(({ key, label, Icon }) => (
              <li key={key} role="none">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onPick(key);
                  }}
                  className="transition-ui flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-[13px] text-text-secondary hover:bg-surface-hover hover:text-text"
                >
                  <Icon className="size-4" aria-hidden />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

// ---- Placement Pulse (UI §10) ------------------------------------------------

function PulseSection({
  state,
}: {
  state: ReturnType<typeof useApiResource<DashboardData>>;
}): React.ReactElement {
  return (
    <Section title="Placement Pulse" iconName="Target">
      <DataState
        status={state.status}
        data={state.data}
        loading={
          <div className="p-4">
            <SkeletonMetrics count={2} />
          </div>
        }
        empty={{
          iconName: 'Target',
          title: 'Nothing to measure yet.',
          description: 'Add an application and your pulse starts here.',
        }}
        error={{ message: state.error?.message, onRetry: state.reload }}
      >
        {(data) => {
          const { readiness, counts } = data.pulse;
          return (
            <div className="p-4">
              <div className="flex items-center gap-4">
                <ReadinessRing score={readiness.score} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3>Placement Readiness</h3>
                    <ReadinessInfo readiness={readiness} />
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                    From your applications, preparation, upcoming assessments and recorded rounds.
                  </p>
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-control border border-border bg-border">
                {[
                  ['Applications', counts.applications],
                  ['Interviews', counts.interviews],
                  ['OAs', counts.assessments],
                  ['Offers', counts.offers],
                ].map(([label, value]) => (
                  <div key={label} className="bg-surface p-3">
                    <dt className="eyebrow">{label}</dt>
                    <dd className="tabular mt-0.5 text-[22px] leading-7 font-bold text-text">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        }}
      </DataState>
    </Section>
  );
}

/**
 * A subtle ring (UI §10), not a gauge. The number is the thing; the ring only
 * echoes it, and both are labelled so neither relies on colour or length alone
 * (UI §46).
 */
function ReadinessRing({ score }: { score: number }): React.ReactElement {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  return (
    <div
      className="relative size-[88px] shrink-0"
      role="img"
      aria-label={`Placement Readiness ${score} out of 100`}
    >
      <svg viewBox="0 0 88 88" className="size-full -rotate-90" aria-hidden>
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          strokeWidth="7"
          className="stroke-surface-2"
        />
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * circumference} ${circumference}`}
          className="stroke-primary transition-all duration-300"
        />
      </svg>
      <span className="tabular absolute inset-0 flex items-center justify-center text-[26px] font-bold text-text">
        {score}
      </span>
    </div>
  );
}

/** UI §10's tooltip, plus the honest breakdown behind the number. */
function ReadinessInfo({ readiness }: { readiness: Readiness }): React.ReactElement {
  // A tap opens it as well as hover and focus: a tooltip that only hover reached would be
  // out of reach on a phone.
  const [open, setOpen] = React.useState(false);
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root open={open} onOpenChange={setOpen}>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            aria-label="How Placement Readiness is calculated"
            onClick={(event) => {
              // Stops the tooltip closing itself on the same tap that opened it.
              event.preventDefault();
              setOpen(true);
            }}
            className="transition-ui text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Info className="size-3.5" aria-hidden />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="bottom"
            align="start"
            sideOffset={6}
            className="z-50 max-w-72 rounded-card border border-border bg-surface-overlay p-3 text-xs leading-relaxed text-text-secondary shadow-overlay"
          >
            <p>
              Calculated from application activity, preparation progress, upcoming assessments and
              historical performance.
            </p>
            <p className="mt-2 font-medium text-text">What it counts right now:</p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {readiness.components.map((c) => (
                <li key={c.key}>
                  {c.label} ({c.weight}%): {c.detail}
                </li>
              ))}
            </ul>
            {readiness.notes.map((n) => (
              <p key={n} className="mt-2 text-text-muted">
                {n}
              </p>
            ))}
            {readiness.pendingInputs.length > 0 ? (
              <p className="mt-2 text-text-muted">
                Not counted yet: {readiness.pendingInputs.join(', ').toLowerCase()}.
              </p>
            ) : null}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

// ---- Upcoming (UI §11) -------------------------------------------------------

function dayLabel(date: Date): string {
  const days = calendarDaysUntil(date);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : formatDate(date);
}

function UpcomingSection({
  state,
  onAddEvent,
}: {
  state: ReturnType<typeof useApiResource<DashboardData>>;
  onAddEvent: () => void;
}): React.ReactElement {
  return (
    <Section
      title="Upcoming"
      iconName="CalendarClock"
      meta={state.data ? String(state.data.upcoming.length) : undefined}
      action={
        <Button size="sm" variant="ghost" onClick={onAddEvent}>
          <Plus className="size-3.5" aria-hidden />
          Add event
        </Button>
      }
    >
      <DataState
        status={state.status}
        data={state.data?.upcoming}
        loading={<SkeletonRows rows={3} />}
        empty={{
          iconName: 'CalendarClock',
          title: 'Nothing scheduled.',
          description:
            'Assessments, interviews and talks you add will show up here with a countdown.',
          action: { label: 'Add an event', onClick: onAddEvent },
        }}
        error={{ message: state.error?.message, onRetry: state.reload }}
      >
        {(events) => {
          let lastDay = '';
          return (
            <ul>
              {events.map((event) => {
                const start = new Date(event.startsAt);
                const label = dayLabel(start);
                const showDay = label !== lastDay;
                lastDay = label;
                const category = CALENDAR_CATEGORY_LABELS[event.category];
                const company = event.application?.opportunity.company;
                const actionable =
                  event.category === 'INTERVIEW' || event.category === 'ONLINE_ASSESSMENT';
                const href = event.application
                  ? `/applications/${event.application.id}`
                  : actionable
                    ? '/preparation'
                    : '/calendar';

                return (
                  <li key={event.id}>
                    {showDay ? (
                      <p className="eyebrow border-b border-border-subtle bg-surface-2/50 px-4 py-1.5">
                        {label}
                      </p>
                    ) : null}
                    <SectionRow>
                      {company ? (
                        <CompanyAvatar name={company.name} logoUrl={company.logoUrl} />
                      ) : (
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] bg-surface-2 text-text-muted">
                          <Icon name={category.icon} className="size-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-text">
                          {company?.name ?? event.title}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <StatusBadge status={category} />
                          <span className="tabular text-xs text-text-muted">
                            {formatTime(start)} · {countdown(start)}
                          </span>
                        </div>
                      </div>
                      <Button asChild size="sm" variant="secondary">
                        <Link href={href}>{actionable ? 'Prepare' : 'View'}</Link>
                      </Button>
                    </SectionRow>
                  </li>
                );
              })}
            </ul>
          );
        }}
      </DataState>
    </Section>
  );
}

// ---- Attention Required (UI §13) ---------------------------------------------

function AttentionSection({
  state,
}: {
  state: ReturnType<typeof useApiResource<DashboardData>>;
}): React.ReactElement {
  return (
    <Section title="Attention required" iconName="Flame">
      <DataState
        status={state.status}
        data={state.data?.attention}
        loading={<SkeletonRows rows={2} withAvatar={false} />}
        empty={{
          iconName: 'CheckCircle2',
          title: 'Nothing needs you right now.',
          description: 'Enjoy the breathing room.',
        }}
        error={{ message: state.error?.message, onRetry: state.reload }}
      >
        {(items) => (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="transition-ui flex items-start gap-2.5 border-b border-border-subtle px-4 py-2.5 last:border-b-0 hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {item.tone === 'success' ? (
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-tone-success"
                      aria-hidden
                    />
                  ) : (
                    <TriangleAlert
                      className={cn(
                        'mt-0.5 size-4 shrink-0',
                        item.tone === 'warning' ? 'text-tone-warning' : 'text-tone-info',
                      )}
                      aria-hidden
                    />
                  )}
                  <span className="text-[13px] text-text">
                    {item.title}
                    {item.startsAt ? (
                      <span className="text-text-secondary">
                        {' '}
                        · {countdown(new Date(item.startsAt)).toLowerCase()}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DataState>
    </Section>
  );
}

// ---- Funnel (UI §14) ---------------------------------------------------------

const FUNNEL_TABS: { value: ApplicationChannel | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ON_CAMPUS', label: 'On-Campus' },
  { value: 'OFF_CAMPUS', label: 'Off-Campus' },
];

/**
 * The application funnel (UI §14, FR-042): a clean ladder with conversion
 * percentages, switchable by channel. Bars are SVG, with the count written beside
 * each — length alone is never the message (UI §46) — and there is no pie chart.
 */
function FunnelSection(): React.ReactElement {
  const [channel, setChannel] = React.useState<ApplicationChannel | 'ALL'>('ALL');
  const funnel = useApiResource<FunnelRow[]>(`/analytics/funnel?channel=${channel}`);
  const max = Math.max(1, ...(funnel.data ?? []).map((r) => r.count));
  const empty = funnel.data?.every((r) => r.count === 0);

  return (
    <Section
      title="Application funnel"
      iconName="ChartNoAxesColumn"
      action={
        <div
          role="group"
          aria-label="Channel"
          className="flex rounded-control border border-border p-0.5"
        >
          {FUNNEL_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={channel === tab.value}
              onClick={() => setChannel(tab.value)}
              className={cn(
                'transition-ui rounded-[5px] px-2 py-0.5 text-[11px]',
                channel === tab.value
                  ? 'bg-accent-surface font-medium text-text'
                  : 'text-text-secondary hover:text-text',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      }
    >
      <DataState
        status={funnel.status}
        data={empty ? [] : funnel.data}
        loading={
          <div className="flex flex-col gap-3 p-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        }
        empty={{
          iconName: 'ChartNoAxesColumn',
          title: 'No applications to chart yet.',
          description: 'Once you apply, you will see how far each one gets.',
        }}
        error={{ message: funnel.error?.message, onRetry: funnel.reload }}
      >
        {(rows) => (
          <ol className="flex flex-col gap-3 p-4">
            {rows.map((row) => (
              <li key={row.key} className="grid grid-cols-[88px_1fr_88px] items-center gap-3">
                <span className="text-xs text-text-secondary">{row.label}</span>
                <svg
                  viewBox="0 0 100 10"
                  preserveAspectRatio="none"
                  className="h-2.5 w-full"
                  role="img"
                  aria-label={`${row.label}: ${row.count}`}
                >
                  <rect width="100" height="10" rx="2" className="fill-surface-2" />
                  <rect
                    width={(row.count / max) * 100}
                    height="10"
                    rx="2"
                    className="fill-primary"
                  />
                </svg>
                <span className="tabular flex items-baseline justify-end gap-1.5 text-right">
                  <span className="text-[15px] font-bold text-text">{row.count}</span>
                  <span className="w-9 text-[11px] text-text-muted">
                    {row.conversionFromPrevious === null ? '' : `${row.conversionFromPrevious}%`}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </DataState>
    </Section>
  );
}
