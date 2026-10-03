'use client';

import * as React from 'react';
import {
  CALENDAR_CATEGORY_LABELS,
  CALENDAR_EVENT_CATEGORIES,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  humanise,
  quickEventSchema,
  quickTaskSchema,
} from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

/** "YYYY-MM-DDTHH:mm" for a datetime-local input, in the student's own time zone. */
function localInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A datetime-local value is local time with no offset; the API wants an instant. */
const toInstant = (value: string): string | undefined =>
  value ? new Date(value).toISOString() : undefined;

// ---- task --------------------------------------------------------------------

export function QuickTaskDialog(props: Props): React.ReactElement | null {
  return props.open ? <TaskForm {...props} /> : null;
}

function TaskForm({ onOpenChange, onCreated }: Props): React.ReactElement {
  const f = useEntityForm({
    schema: quickTaskSchema,
    defaults: {
      title: '',
      category: 'PREPARATION',
      priority: 'SHOULD_DO',
      estimateMinutes: '',
      dueAt: '',
    },
    build: (v) => ({
      title: v.title,
      category: v.category,
      priority: v.priority,
      estimateMinutes: v.estimateMinutes || undefined,
      dueAt: toInstant(v.dueAt ?? ''),
    }),
    onSave: (value) => apiSend('POST', '/tasks', value),
    onDone: () => {
      toast.success('Task added');
      onCreated?.();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Add a task"
      description="One thing you want to get done."
      submitLabel="Add task"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Task" htmlFor="t-title" error={f.errors.title?.message}>
        <Input
          id="t-title"
          autoFocus
          placeholder="Solve 2 binary search problems"
          {...f.register('title')}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Category" htmlFor="t-cat">
          <select id="t-cat" className={selectClass} {...f.register('category')}>
            {TASK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {humanise(c)}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="How much it matters" htmlFor="t-pri">
          <select id="t-pri" className={selectClass} {...f.register('priority')}>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {TASK_PRIORITY_LABELS[p].label}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Estimate (minutes)"
          htmlFor="t-est"
          error={f.errors.estimateMinutes?.message}
        >
          <Input
            id="t-est"
            inputMode="numeric"
            placeholder="30"
            {...f.register('estimateMinutes')}
          />
        </FormField>
        <FormField label="Due" htmlFor="t-due" error={f.errors.dueAt?.message}>
          <Input id="t-due" type="datetime-local" {...f.register('dueAt')} />
        </FormField>
      </div>
    </FormDialog>
  );
}

// ---- event -------------------------------------------------------------------

export function QuickEventDialog(props: Props): React.ReactElement | null {
  return props.open ? <EventForm {...props} /> : null;
}

function EventForm({ onOpenChange, onCreated }: Props): React.ReactElement {
  // This time tomorrow, so the form is never blank. Read once, in a lazy
  // initialiser, so the default does not drift while the dialog is open.
  const [defaultStart] = React.useState(() =>
    localInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)),
  );
  const f = useEntityForm({
    schema: quickEventSchema,
    defaults: {
      title: '',
      category: 'ONLINE_ASSESSMENT',
      startsAt: defaultStart,
      location: '',
      meetingUrl: '',
    },
    build: (v) => ({
      title: v.title,
      category: v.category,
      startsAt: toInstant(v.startsAt ?? ''),
      location: v.location,
      meetingUrl: v.meetingUrl,
    }),
    onSave: (value) => apiSend('POST', '/calendar/events', value),
    onDone: () => {
      toast.success('Event added');
      onCreated?.();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Add an event"
      description="An assessment, interview, talk or deadline."
      submitLabel="Add event"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="What is it" htmlFor="ev-title" error={f.errors.title?.message}>
        <Input
          id="ev-title"
          autoFocus
          placeholder="Epsilon online assessment"
          {...f.register('title')}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Type" htmlFor="ev-cat">
          <select id="ev-cat" className={selectClass} {...f.register('category')}>
            {CALENDAR_EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CALENDAR_CATEGORY_LABELS[c].label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="When" htmlFor="ev-when" error={f.errors.startsAt?.message}>
          <Input id="ev-when" type="datetime-local" {...f.register('startsAt')} />
        </FormField>
      </div>
      <FormField
        label="Where"
        htmlFor="ev-loc"
        hint="A room, or leave it for a meeting link."
        error={f.errors.location?.message}
      >
        <Input id="ev-loc" {...f.register('location')} />
      </FormField>
      <FormField label="Meeting link" htmlFor="ev-url" error={f.errors.meetingUrl?.message}>
        <Input id="ev-url" placeholder="https://..." {...f.register('meetingUrl')} />
      </FormField>
    </FormDialog>
  );
}
