'use client';

import * as React from 'react';
import { CALENDAR_CATEGORY_LABELS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { dayHeading, dayKey, groupByDay, monthGrid, sameDay, weekDays } from '@/lib/calendar-utils';
import { toneClasses } from '@/lib/tones';
import { Icon } from '@/components/shared/icon';
import { EventLine, timeLabel } from './event-line';
import type { CalendarEventRow } from './types';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface ViewProps {
  anchor: Date;
  events: CalendarEventRow[];
  onOpen: (event: CalendarEventRow) => void;
  /** Drill into a day: used by "+N more" and by tapping a day on a phone. */
  onPickDay: (day: Date) => void;
}

/**
 * Month (UI §23). Six whole weeks. Each event is a chip with its category icon,
 * the time and the title; a day with more than will fit says "+N more" and opens
 * the week. On a phone the cell cannot hold text, so it shows the category icons
 * and tapping the day lists everything that day underneath.
 */
/** The month grid as weeks, so each row is a row to a screen reader. */
const weekRows = (days: Date[]): Date[][] =>
  Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7));

export function MonthView({ anchor, events, onOpen, onPickDay }: ViewProps): React.ReactElement {
  const days = React.useMemo(() => monthGrid(anchor), [anchor]);
  const byDay = React.useMemo(() => groupByDay(events, days), [events, days]);
  const [selected, setSelected] = React.useState<Date | null>(null);
  const [today] = React.useState(() => new Date());
  const selectedEvents = selected ? (byDay.get(dayKey(selected)) ?? []) : [];

  return (
    <div>
      <div
        role="grid"
        aria-label="Month"
        className="overflow-hidden rounded-card border border-border bg-surface"
      >
        <div role="row" className="grid grid-cols-7 border-b border-border">
          {WEEKDAYS.map((name) => (
            <div
              key={name}
              role="columnheader"
              className="eyebrow px-2 py-1.5 text-center md:text-left"
            >
              {name}
            </div>
          ))}
        </div>
        <div role="rowgroup">
          {weekRows(days).map((week, w) => (
            <div key={dayKey(week[0] as Date)} role="row" className="grid grid-cols-7">
              {week.map((day, d) => {
                const index = w * 7 + d;
                const list = byDay.get(dayKey(day)) ?? [];
                const inMonth = day.getMonth() === anchor.getMonth();
                const isToday = sameDay(day, today);
                return (
                  <div
                    key={dayKey(day)}
                    role="gridcell"
                    className={cn(
                      'min-h-14 border-b border-border-subtle p-1 md:min-h-28 md:p-1.5',
                      index % 7 !== 6 && 'border-r',
                      !inMonth && 'bg-surface-2/50',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(day);
                        if (window.matchMedia('(min-width: 768px)').matches) onPickDay(day);
                      }}
                      aria-label={`${dayHeading(day, today)}, ${list.length} ${list.length === 1 ? 'event' : 'events'}`}
                      aria-current={isToday ? 'date' : undefined}
                      className={cn(
                        'tabular transition-ui flex size-6 items-center justify-center rounded-full text-xs',
                        'hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring',
                        inMonth ? 'text-text' : 'text-text-muted',
                        isToday &&
                          'bg-primary font-semibold text-primary-foreground hover:bg-primary',
                        selected && sameDay(day, selected) && !isToday && 'ring-1 ring-primary',
                      )}
                    >
                      {day.getDate()}
                    </button>

                    {/* Phone: icons only. */}
                    <div className="mt-1 flex flex-wrap gap-0.5 md:hidden">
                      {list.slice(0, 3).map((event) => {
                        const category = CALENDAR_CATEGORY_LABELS[event.category];
                        return (
                          <Icon
                            key={event.id}
                            name={category.icon}
                            className={cn('size-3', toneClasses(category.tone).text)}
                          />
                        );
                      })}
                    </div>

                    {/* Tablet and up: chips. */}
                    <div className="mt-1 hidden flex-col gap-0.5 md:flex">
                      {list.slice(0, 3).map((event) => {
                        const category = CALENDAR_CATEGORY_LABELS[event.category];
                        const tone = toneClasses(category.tone);
                        return (
                          <button
                            key={event.id}
                            type="button"
                            onClick={() => onOpen(event)}
                            title={`${category.label}: ${event.title}`}
                            className={cn(
                              'transition-ui flex min-w-0 items-center gap-1 rounded-[5px] px-1 py-0.5 text-left text-[11px] leading-4',
                              'focus-visible:outline-2 focus-visible:outline-ring',
                              tone.chip,
                            )}
                          >
                            <Icon name={category.icon} className="size-3 shrink-0" />
                            <span className="tabular shrink-0">{timeLabel(event)}</span>
                            <span className="truncate font-medium">{event.title}</span>
                          </button>
                        );
                      })}
                      {list.length > 3 ? (
                        <button
                          type="button"
                          onClick={() => onPickDay(day)}
                          className="transition-ui rounded-[5px] px-1 text-left text-[11px] text-text-secondary hover:text-text"
                        >
                          +{list.length - 3} more
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Phone: the tapped day, listed in full. */}
      {selected ? (
        <div className="mt-3 md:hidden">
          <h3 className="eyebrow mb-1">{dayHeading(selected, today)}</h3>
          {selectedEvents.length === 0 ? (
            <p className="text-xs text-text-muted">Nothing scheduled.</p>
          ) : (
            selectedEvents.map((event) => (
              <EventLine key={event.id} event={event} onOpen={onOpen} />
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Week (UI §23). One column per day, listing that day's events in time order.
 * Not an hour grid: placement events are a handful a day, and what a student
 * scans for is what is on and when, not a blank timetable.
 */
export function WeekView({ anchor, events, onOpen }: ViewProps): React.ReactElement {
  const days = React.useMemo(() => weekDays(anchor), [anchor]);
  const byDay = React.useMemo(() => groupByDay(events, days), [events, days]);
  const [today] = React.useState(() => new Date());

  return (
    <div className="grid gap-px overflow-hidden rounded-card border border-border bg-border md:grid-cols-7">
      {days.map((day) => {
        const list = byDay.get(dayKey(day)) ?? [];
        const isToday = sameDay(day, today);
        return (
          <section
            key={dayKey(day)}
            aria-label={dayHeading(day, today)}
            className={cn('min-h-24 bg-surface p-2 md:min-h-72', isToday && 'bg-accent-surface/40')}
          >
            <h3
              className={cn(
                'mb-1.5 text-xs font-medium',
                isToday ? 'text-primary' : 'text-text-secondary',
              )}
            >
              {dayHeading(day, today)}
              <span className="tabular ml-1.5 text-text-muted">{day.getDate()}</span>
            </h3>
            {list.length === 0 ? (
              <p className="text-[11px] text-text-muted">Nothing scheduled.</p>
            ) : (
              <div className="flex flex-col gap-1">
                {list.map((event) => (
                  <EventLine key={event.id} event={event} onOpen={onOpen} showSync={false} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Agenda (UI §23): the next month as a list, grouped under each day that has something. */
export function AgendaView({ anchor, events, onOpen }: ViewProps): React.ReactElement {
  const days = React.useMemo(
    () =>
      Array.from(
        { length: 31 },
        (_, i) => new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + i),
      ),
    [anchor],
  );
  const byDay = React.useMemo(() => groupByDay(events, days), [events, days]);
  const [today] = React.useState(() => new Date());
  const busy = days.filter((day) => (byDay.get(dayKey(day)) ?? []).length > 0);

  return (
    <div className="flex flex-col gap-4">
      {busy.map((day) => (
        <section key={dayKey(day)} aria-label={dayHeading(day, today)}>
          <h3 className="eyebrow mb-1 px-1">{dayHeading(day, today)}</h3>
          <div className="rounded-card border border-border bg-surface p-1">
            {(byDay.get(dayKey(day)) ?? []).map((event) => (
              <EventLine key={event.id} event={event} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
