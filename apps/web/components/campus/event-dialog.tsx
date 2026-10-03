'use client';

import * as React from 'react';
import {
  CAMPUS_EVENT_LABELS,
  CAMPUS_EVENT_TYPES,
  campusEventSchema,
  updateCampusEventSchema,
} from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';
import { selectClass } from './rule-fields';
import type { CampusEventRow } from './types';

/** "YYYY-MM-DDTHH:mm" for a datetime-local input, in the student's own time zone. */
function localInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A datetime-local value is local time with no offset; the API wants an instant. */
const toInstant = (value: string | undefined): string | undefined =>
  value ? new Date(value).toISOString() : undefined;

export interface EventDialogTarget {
  driveId: string;
  /** Present when editing; absent when adding. */
  event?: CampusEventRow;
  /** Pre-selects the type, e.g. when adding from a process stage. */
  defaultType?: CampusEventRow['type'];
}

/**
 * Adds or edits a campus event (FR-012): a PPT, assessment, interview or result
 * with a date and time and a place or link. Adding one also puts it on the
 * calendar and the dashboard's Upcoming list, which the server does.
 */
export function EventDialog({
  target,
  onOpenChange,
  onSaved,
}: {
  target: EventDialogTarget | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  return target ? <Form target={target} onOpenChange={onOpenChange} onSaved={onSaved} /> : null;
}

function Form({
  target,
  onOpenChange,
  onSaved,
}: {
  target: EventDialogTarget;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const editing = target.event;
  // Tomorrow at 10:00, so a new event is never blank. Read once, in a lazy
  // initialiser, so the default does not drift while the dialog is open.
  const [defaultStart] = React.useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(10, 0, 0, 0);
    return localInputValue(d);
  });

  const f = useEntityForm<unknown>({
    schema: editing ? updateCampusEventSchema : campusEventSchema,
    defaults: {
      type: editing?.type ?? target.defaultType ?? 'ONLINE_ASSESSMENT',
      title: editing?.title ?? '',
      startsAt: editing ? localInputValue(new Date(editing.startsAt)) : defaultStart,
      endsAt: editing?.endsAt ? localInputValue(new Date(editing.endsAt)) : '',
      location: editing?.location ?? '',
      meetingUrl: editing?.meetingUrl ?? '',
      instructions: editing?.instructions ?? '',
    },
    build: (v) =>
      editing
        ? {
            type: v.type,
            // A blank title keeps the current one; the server never stores an empty title.
            title: v.title,
            startsAt: toInstant(v.startsAt),
            endsAt: toInstant(v.endsAt) ?? null,
            location: v.location,
            meetingUrl: v.meetingUrl,
            instructions: v.instructions,
          }
        : {
            type: v.type,
            title: v.title,
            startsAt: toInstant(v.startsAt),
            endsAt: toInstant(v.endsAt),
            location: v.location,
            meetingUrl: v.meetingUrl,
            instructions: v.instructions,
          },
    onSave: (value) =>
      editing
        ? apiSend('PATCH', `/campus/events/${editing.id}`, value)
        : apiSend('POST', `/campus/drives/${target.driveId}/events`, value),
    onDone: () => {
      toast.success(editing ? 'Event updated' : 'Event added');
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit event' : 'Add an event'}
      description="A talk, assessment or interview for this drive."
      submitLabel={editing ? 'Save' : 'Add event'}
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Kind" htmlFor="ce-type">
          <select id="ce-type" className={selectClass} {...f.register('type')}>
            {CAMPUS_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {CAMPUS_EVENT_LABELS[t].label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Title" htmlFor="ce-title" hint="Optional. Defaults to the kind.">
          <Input id="ce-title" {...f.register('title')} />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Starts" htmlFor="ce-start" error={f.errors.startsAt?.message}>
          <Input id="ce-start" type="datetime-local" {...f.register('startsAt')} />
        </FormField>
        <FormField label="Ends" htmlFor="ce-end" hint="Optional." error={f.errors.endsAt?.message}>
          <Input id="ce-end" type="datetime-local" {...f.register('endsAt')} />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Where" htmlFor="ce-where">
          <Input id="ce-where" placeholder="Seminar hall, Room 204" {...f.register('location')} />
        </FormField>
        <FormField label="Meeting link" htmlFor="ce-link" error={f.errors.meetingUrl?.message}>
          <Input id="ce-link" placeholder="https://" {...f.register('meetingUrl')} />
        </FormField>
      </div>

      <FormField
        label="Instructions"
        htmlFor="ce-notes"
        hint="Anything the notice says to bring or do."
      >
        <Textarea id="ce-notes" rows={2} {...f.register('instructions')} />
      </FormField>
    </FormDialog>
  );
}
