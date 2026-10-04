'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { DEFAULT_REMINDER_OFFSETS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { rangeFor, shiftAnchor, titleFor, type CalendarView } from '@/lib/calendar-utils';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { AgendaView, MonthView, WeekView } from './calendar-views';
import { CalendarEventDialog, type CalendarDialogTarget } from './calendar-event-dialog';
import { ConnectCalendarLink } from './add-to-calendar';
import { EventLine } from './event-line';
import { dayHeading, dayKey, groupByDay } from '@/lib/calendar-utils';
import {
  usableCalendar,
  type CalendarEventRow,
  type CalendarPreferences,
  type ProviderConnection,
} from './types';

const VIEWS: { value: CalendarView; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'agenda', label: 'Agenda' },
];

/**
 * The calendar (UI §23). Placement-specific rather than a Google Calendar clone:
 * Month, Week and Agenda, category colours that always come with an icon and a
 * label, and an Upcoming panel on the right.
 */
export function CalendarPage(): React.ReactElement {
  const [view, setView] = React.useState<CalendarView>('month');
  const [anchor, setAnchor] = React.useState(() => new Date());
  const [dialog, setDialog] = React.useState<CalendarDialogTarget | null>(null);

  const range = React.useMemo(() => rangeFor(view, anchor), [view, anchor]);
  const path = `/calendar/events?from=${encodeURIComponent(range.from.toISOString())}&to=${encodeURIComponent(range.to.toISOString())}`;
  const events = useApiResource<CalendarEventRow[]>(path);
  const upcoming = useApiResource<CalendarEventRow[]>('/calendar/events/upcoming?limit=8');
  const prefs = useApiResource<CalendarPreferences>('/calendar/preferences');
  const connections = useApiResource<ProviderConnection[]>('/integrations');

  const connected = usableCalendar(connections.data);
  const goToDay = (day: Date): void => {
    setAnchor(day);
    setView('week');
  };

  return (
    <>
      <PageHeader
        title="Calendar"
        subtitle="Talks, assessments, interviews and deadlines in one place."
        actions={
          <Button variant="primary" onClick={() => setDialog({})}>
            <Plus className="size-4" aria-hidden />
            Add event
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0" role="region" aria-label="Calendar events">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Calendar view"
              className="flex rounded-control border border-border p-0.5"
            >
              {VIEWS.map((v) => (
                <button
                  key={v.value}
                  type="button"
                  aria-pressed={view === v.value}
                  onClick={() => setView(v.value)}
                  className={cn(
                    'transition-ui rounded-[6px] px-2.5 py-1 text-xs',
                    view === v.value
                      ? 'bg-accent-surface font-medium text-text'
                      : 'text-text-secondary hover:text-text',
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label="Previous"
                onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}
              >
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setAnchor(new Date())}>
                Today
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Next"
                onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}
              >
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </div>

            <h2 className="text-[15px] font-semibold text-text" aria-live="polite">
              {titleFor(view, anchor)}
            </h2>
          </div>

          <DataState
            status={events.status}
            // Wrapped so an empty window still draws the grid instead of an empty state.
            data={events.data ? { rows: events.data } : null}
            loading={<SkeletonRows rows={6} />}
            empty={{ iconName: 'Calendar', title: '', description: '' }}
            error={{ message: events.error?.message, onRetry: events.reload }}
          >
            {({ rows }) => {
              const props = {
                anchor,
                events: rows,
                onOpen: (e: CalendarEventRow) => setDialog({ event: e }),
                onPickDay: goToDay,
              };
              return view === 'month' ? (
                <MonthView {...props} />
              ) : view === 'week' ? (
                <WeekView {...props} />
              ) : (
                <AgendaView {...props} />
              );
            }}
          </DataState>

          {events.status === 'success' && (events.data ?? []).length === 0 ? (
            <p className="mt-3 text-xs text-text-secondary">
              Nothing in this {view === 'agenda' ? 'stretch' : view}. Add the dates as your
              placement cell announces them.
            </p>
          ) : null}
        </div>

        <aside aria-label="Upcoming" className="flex flex-col gap-4">
          <UpcomingPanel
            events={upcoming.data}
            status={upcoming.status}
            onRetry={upcoming.reload}
            onOpen={(e) => setDialog({ event: e })}
          />
          {connections.status === 'success' && !connected ? (
            <p className="rounded-card border border-border bg-surface px-4 py-3 text-xs leading-relaxed text-text-secondary">
              Want these on your phone?{' '}
              <ConnectCalendarLink>Connect Google or Outlook</ConnectCalendarLink> and add events
              with one click.
            </p>
          ) : null}
        </aside>
      </div>

      <CalendarEventDialog
        target={dialog}
        defaultOffsets={prefs.data?.defaultReminderOffsets ?? [...DEFAULT_REMINDER_OFFSETS]}
        connectedCalendarName={connected?.calendarName ?? null}
        onOpenChange={(open) => !open && setDialog(null)}
      />
    </>
  );
}

/** UI §23's Upcoming list: Today, Tomorrow, then dates, with the time on each. */
function UpcomingPanel({
  events,
  status,
  onRetry,
  onOpen,
}: {
  events: CalendarEventRow[] | null;
  status: 'loading' | 'error' | 'success';
  onRetry: () => void;
  onOpen: (event: CalendarEventRow) => void;
}): React.ReactElement {
  const [today] = React.useState(() => new Date());
  const days = React.useMemo(() => {
    const seen = new Map<string, Date>();
    for (const e of events ?? []) {
      const d = new Date(e.startsAt);
      seen.set(dayKey(d), new Date(d.getFullYear(), d.getMonth(), d.getDate()));
    }
    return [...seen.values()];
  }, [events]);
  const grouped = React.useMemo(() => groupByDay(events ?? [], days), [events, days]);

  return (
    <Section title="Upcoming" iconName="Clock">
      <DataState
        status={status}
        data={events}
        loading={<SkeletonRows rows={4} />}
        empty={{
          iconName: 'CalendarClock',
          title: 'Nothing coming up.',
          description: 'Your next talk, assessment or interview will show here.',
        }}
        error={{ onRetry }}
      >
        {() => (
          <div className="flex flex-col gap-3 p-2">
            {days.map((day) => (
              <section key={dayKey(day)} aria-label={dayHeading(day, today)}>
                <h3 className="eyebrow mb-1 px-1">{dayHeading(day, today)}</h3>
                {(grouped.get(dayKey(day)) ?? []).map((event) => (
                  <EventLine key={event.id} event={event} onOpen={onOpen} showSync={false} />
                ))}
              </section>
            ))}
          </div>
        )}
      </DataState>
    </Section>
  );
}
