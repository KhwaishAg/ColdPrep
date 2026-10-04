'use client';

import * as React from 'react';
import { Trash2 } from 'lucide-react';
import {
  CALENDAR_CATEGORY_LABELS,
  CALENDAR_EVENT_CATEGORIES,
  REMINDER_PRESETS,
  SYNC_STATUS_LABELS,
  calendarEventSchema,
  updateCalendarEventSchema,
} from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { useEntityForm } from '@/lib/use-entity-form';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { StatusInline } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { AddToCalendarButton } from './add-to-calendar';
import type { CalendarEventRow } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/** "YYYY-MM-DDTHH:mm" for a datetime-local input, in the student's own time zone. */
function localInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const toInstant = (value: string | undefined): string | undefined =>
  value ? new Date(value).toISOString() : undefined;

export interface CalendarDialogTarget {
  /** Present when editing; absent when adding. */
  event?: CalendarEventRow;
  /** The day clicked, for a new event. */
  day?: Date;
}

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

/**
 * Add or edit an event (FR-012, FR-045): what it is, when, where, and which
 * reminders to set. Editing also shows where the event stands with the connected
 * calendar and lets the student add or retry it, or delete the event.
 */
export function CalendarEventDialog({
  target,
  defaultOffsets,
  connectedCalendarName,
  onOpenChange,
}: {
  target: CalendarDialogTarget | null;
  defaultOffsets: number[];
  connectedCalendarName: string | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  if (!target) return null;
  if (!target.event) {
    return (
      <Form
        target={target}
        defaultOffsets={defaultOffsets}
        connectedCalendarName={connectedCalendarName}
        onOpenChange={onOpenChange}
      />
    );
  }
  return (
    <EditLoader
      event={target.event}
      defaultOffsets={defaultOffsets}
      connectedCalendarName={connectedCalendarName}
      onOpenChange={onOpenChange}
    />
  );
}

/**
 * Loads the event afresh before editing it. The row the student clicked came from
 * a list that may be a moment out of date (they could have saved a change a second
 * ago), and saving from stale reminders would quietly put the old ones back.
 * If the load fails, the dialog still opens from the row, but without claiming to
 * know the reminders, so it cannot overwrite them.
 */
function EditLoader({
  event,
  defaultOffsets,
  connectedCalendarName,
  onOpenChange,
}: {
  event: CalendarEventRow;
  defaultOffsets: number[];
  connectedCalendarName: string | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  const fresh = useApiResource<CalendarEventRow>(`/calendar/events/${event.id}`);
  if (fresh.status === 'loading') return null;
  const current = fresh.data ?? { ...event, reminders: undefined };
  return (
    <Form
      target={{ event: current }}
      defaultOffsets={defaultOffsets}
      connectedCalendarName={connectedCalendarName}
      onOpenChange={onOpenChange}
    />
  );
}

function Form({
  target,
  defaultOffsets,
  connectedCalendarName,
  onOpenChange,
}: {
  target: CalendarDialogTarget;
  defaultOffsets: number[];
  connectedCalendarName: string | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const editing = target.event;
  // An event that arrived without its reminders must not have them overwritten by omission.
  const remindersKnown = !editing || editing.reminders !== undefined;
  const [defaultStart] = React.useState(() => {
    const d = target.day ? new Date(target.day) : new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(10, 0, 0, 0);
    return localInputValue(d);
  });
  const [offsets, setOffsets] = React.useState<number[]>(() =>
    editing
      ? (editing.reminders ?? [])
          .filter((r) => r.offsetMinutes !== null && r.status !== 'CANCELLED')
          .map((r) => r.offsetMinutes as number)
      : defaultOffsets,
  );
  const [confirming, setConfirming] = React.useState(false);

  const f = useEntityForm<unknown>({
    schema: editing ? updateCalendarEventSchema : calendarEventSchema,
    defaults: {
      title: editing?.title ?? '',
      category: editing?.category ?? 'ONLINE_ASSESSMENT',
      startsAt: editing ? localInputValue(new Date(editing.startsAt)) : defaultStart,
      endsAt: editing?.endsAt ? localInputValue(new Date(editing.endsAt)) : '',
      location: editing?.location ?? '',
      meetingUrl: editing?.meetingUrl ?? '',
      description: editing?.description ?? '',
    },
    build: (v) =>
      editing
        ? {
            title: v.title,
            category: v.category,
            startsAt: toInstant(v.startsAt),
            endsAt: toInstant(v.endsAt) ?? null,
            location: v.location,
            meetingUrl: v.meetingUrl,
            description: v.description,
            ...(remindersKnown ? { reminderOffsets: offsets } : {}),
          }
        : {
            title: v.title,
            category: v.category,
            startsAt: toInstant(v.startsAt),
            endsAt: toInstant(v.endsAt),
            location: v.location,
            meetingUrl: v.meetingUrl,
            description: v.description,
            ...(remindersKnown ? { reminderOffsets: offsets } : {}),
          },
    onSave: (value) =>
      editing
        ? apiSend('PATCH', `/calendar/events/${editing.id}`, value)
        : apiSend('POST', '/calendar/events', value),
    onDone: () => {
      toast.success(editing ? 'Event updated' : 'Event added');
      announceChange();
      onOpenChange(false);
    },
  });

  async function remove(): Promise<void> {
    if (!editing) return;
    try {
      await apiSend('DELETE', `/calendar/events/${editing.id}`);
      toast.success('Event deleted');
      announceChange();
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : 'Could not delete that event.',
      );
      setConfirming(false);
    }
  }

  const toggle = (minutes: number): void =>
    setOffsets((current) =>
      current.includes(minutes) ? current.filter((m) => m !== minutes) : [...current, minutes],
    );

  return (
    <FormDialog
      open
      wide
      onOpenChange={onOpenChange}
      title={editing ? 'Edit event' : 'Add an event'}
      description="A talk, assessment, interview or deadline."
      submitLabel={editing ? 'Save' : 'Add event'}
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Title" htmlFor="cal-title" error={f.errors.title?.message}>
        <Input
          id="cal-title"
          autoFocus
          placeholder="Epsilon online assessment"
          {...f.register('title')}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Kind" htmlFor="cal-cat">
          <select id="cal-cat" className={selectClass} {...f.register('category')}>
            {CALENDAR_EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CALENDAR_CATEGORY_LABELS[c].label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Starts" htmlFor="cal-start" error={f.errors.startsAt?.message}>
          <Input id="cal-start" type="datetime-local" {...f.register('startsAt')} />
        </FormField>
        <FormField label="Ends" htmlFor="cal-end" hint="Optional." error={f.errors.endsAt?.message}>
          <Input id="cal-end" type="datetime-local" {...f.register('endsAt')} />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Where" htmlFor="cal-where">
          <Input id="cal-where" placeholder="Seminar hall, Room 204" {...f.register('location')} />
        </FormField>
        <FormField label="Meeting link" htmlFor="cal-link" error={f.errors.meetingUrl?.message}>
          <Input id="cal-link" placeholder="https://" {...f.register('meetingUrl')} />
        </FormField>
      </div>

      <FormField label="Notes" htmlFor="cal-notes">
        <Textarea id="cal-notes" rows={2} {...f.register('description')} />
      </FormField>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-[13px] font-medium text-text">Remind me</legend>
        <div className="flex flex-wrap gap-2">
          {REMINDER_PRESETS.map((preset) => (
            <label
              key={preset.minutes}
              className="transition-ui flex cursor-pointer items-center gap-2 rounded-control border border-border px-2.5 py-1.5 text-xs text-text hover:bg-surface-hover has-[:checked]:border-primary has-[:checked]:bg-accent-surface"
            >
              <input
                type="checkbox"
                className="accent-primary"
                checked={offsets.includes(preset.minutes)}
                onChange={() => toggle(preset.minutes)}
              />
              {preset.label}
            </label>
          ))}
        </div>
        <p className="text-xs text-text-muted">
          Reminders appear under the bell at the top. One that would already be in the past is
          skipped.
        </p>
      </fieldset>

      {editing ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <StatusInline status={SYNC_STATUS_LABELS[editing.syncStatus]} />
          {editing.syncError ? (
            <span className="text-xs text-text-secondary">{editing.syncError}</span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {editing.syncStatus === 'LOCAL_ONLY' || editing.syncStatus === 'FAILED' ? (
              <AddToCalendarButton
                target={{ eventId: editing.id }}
                size="sm"
                label={
                  editing.syncStatus === 'FAILED'
                    ? 'Try again'
                    : connectedCalendarName
                      ? `Add to ${connectedCalendarName}`
                      : 'Add to calendar'
                }
              />
            ) : null}
            {confirming ? (
              <Button type="button" size="sm" variant="danger" onClick={() => void remove()}>
                Confirm delete
              </Button>
            ) : (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Delete event"
                onClick={() => setConfirming(true)}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </FormDialog>
  );
}
