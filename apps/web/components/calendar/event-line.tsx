'use client';

import * as React from 'react';
import { CALENDAR_CATEGORY_LABELS, SYNC_STATUS_LABELS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { formatTime } from '@/lib/format';
import { toneClasses } from '@/lib/tones';
import { Icon } from '@/components/shared/icon';
import { StatusBadge } from '@/components/shared/status-badge';
import type { CalendarEventRow } from './types';

/** "10:00 am", or "All day". */
export function timeLabel(event: Pick<CalendarEventRow, 'startsAt' | 'isAllDay'>): string {
  return event.isAllDay ? 'All day' : formatTime(new Date(event.startsAt));
}

/**
 * One event as a row: category icon and label (never colour alone, UI §46), the
 * time, the title, the company, and where it stands with the connected calendar.
 */
export function EventLine({
  event,
  onOpen,
  showSync = true,
  className,
}: {
  event: CalendarEventRow;
  onOpen: (event: CalendarEventRow) => void;
  showSync?: boolean;
  className?: string;
}): React.ReactElement {
  const category = CALENDAR_CATEGORY_LABELS[event.category];
  const tone = toneClasses(category.tone);
  const company = event.application?.opportunity.company.name;
  return (
    <button
      type="button"
      onClick={() => onOpen(event)}
      className={cn(
        'transition-ui flex w-full items-start gap-3 rounded-control border-l-2 px-3 py-2 text-left',
        'hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring',
        tone.border,
        className,
      )}
    >
      <Icon name={category.icon} className={cn('mt-0.5 size-4 shrink-0', tone.text)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-text">{event.title}</p>
        <p className="tabular truncate text-xs text-text-secondary">
          {category.label} · {timeLabel(event)}
          {company ? ` · ${company}` : ''}
          {event.location ? ` · ${event.location}` : ''}
        </p>
      </div>
      {showSync && event.syncStatus !== 'LOCAL_ONLY' ? (
        <StatusBadge status={SYNC_STATUS_LABELS[event.syncStatus]} className="shrink-0" />
      ) : null}
    </button>
  );
}
