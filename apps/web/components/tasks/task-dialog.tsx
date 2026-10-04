'use client';

import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  humanise,
  taskSchema,
  updateTaskSchema,
} from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { useEntityForm } from '@/lib/use-entity-form';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import type { ApplicationRow, CompanyListRow } from '@/components/applications/types';
import { endOfLocalDay, localDateInput, type BoardData, type TaskRow } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

export interface TaskDialogTarget {
  /** Present when editing. */
  task?: TaskRow;
  /** For a new task: the column it starts in. */
  columnId?: string;
  /** For a new task: due today unless the student changes it. */
  dueToday?: boolean;
  /** For a new task: a title already typed elsewhere. */
  title?: string;
}

interface TopicRow {
  id: string;
  name: string;
  category: string;
}

/**
 * Add or edit a task (FR-051): title, description, priority, estimate, due date,
 * labels, and links to a company, an application or a topic. Everything the
 * pickers need loads first, so the selects never open empty and then jump.
 *
 * Moving a task to another column is here as well as by dragging: a select works
 * for a keyboard or a screen reader where a drag may not.
 */
export function TaskDialog({
  target,
  onOpenChange,
}: {
  target: TaskDialogTarget | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  if (!target) return null;
  return <Loader target={target} onOpenChange={onOpenChange} />;
}

function Loader({
  target,
  onOpenChange,
}: {
  target: TaskDialogTarget;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  const board = useApiResource<BoardData>('/tasks/board');
  const companies = useApiResource<CompanyListRow[]>('/companies');
  const applications = useApiResource<ApplicationRow[]>('/applications');
  const topics = useApiResource<TopicRow[]>('/tasks/topics');
  // A fresh copy of the task being edited, so the form never starts from a stale row.
  const fresh = useApiResource<TaskRow>(target.task ? `/tasks/${target.task.id}` : null);

  const ready =
    board.data &&
    companies.status !== 'loading' &&
    applications.status !== 'loading' &&
    topics.status !== 'loading' &&
    (!target.task || fresh.status !== 'loading');
  if (!ready || !board.data) return null;

  return (
    <Form
      target={{ ...target, task: fresh.data ?? target.task }}
      board={board.data}
      companies={companies.data ?? []}
      applications={applications.data ?? []}
      topics={topics.data ?? []}
      onOpenChange={onOpenChange}
    />
  );
}

function Form({
  target,
  board,
  companies,
  applications,
  topics,
  onOpenChange,
}: {
  target: TaskDialogTarget;
  board: BoardData;
  companies: CompanyListRow[];
  applications: ApplicationRow[];
  topics: TopicRow[];
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const editing = target.task;
  const [labelIds, setLabelIds] = React.useState<string[]>(editing?.labels.map((l) => l.id) ?? []);
  const [labels, setLabels] = React.useState(board.labels);
  const [newLabel, setNewLabel] = React.useState('');
  const [confirming, setConfirming] = React.useState(false);
  // The edit schema has no column, so the chosen one is remembered here for the move.
  const chosenColumn = React.useRef('');

  const firstColumn = board.columns.find((c) => !c.isDoneColumn) ?? board.columns[0];
  const todayColumn = board.columns.find((c) => c.isTodayColumn);
  const initialColumn =
    editing?.columnId ??
    target.columnId ??
    (target.dueToday ? todayColumn?.id : undefined) ??
    firstColumn?.id ??
    '';
  const [defaultDue] = React.useState(() =>
    target.dueToday && !editing
      ? localDateInput(new Date().toISOString())
      : localDateInput(editing?.dueAt),
  );

  const f = useEntityForm<unknown>({
    schema: editing ? updateTaskSchema : taskSchema,
    defaults: {
      title: editing?.title ?? target.title ?? '',
      description: editing?.description ?? '',
      category: editing?.category ?? 'OTHER',
      priority: editing?.priority ?? 'SHOULD_DO',
      estimateMinutes: editing?.estimateMinutes ? String(editing.estimateMinutes) : '',
      dueAt: defaultDue,
      columnId: initialColumn,
      companyId: editing?.company?.id ?? '',
      applicationId: editing?.application?.id ?? '',
      topicId: editing?.topic?.id ?? '',
    },
    build: (v) => {
      chosenColumn.current = v.columnId ?? '';
      const links = {
        companyId: v.companyId || (editing ? null : undefined),
        applicationId: v.applicationId || (editing ? null : undefined),
        topicId: v.topicId || (editing ? null : undefined),
      };
      return editing
        ? {
            title: v.title,
            description: v.description,
            category: v.category,
            priority: v.priority,
            estimateMinutes: v.estimateMinutes ? Number(v.estimateMinutes) : null,
            dueAt: v.dueAt ? endOfLocalDay(v.dueAt) : null,
            labelIds,
            ...links,
          }
        : {
            title: v.title,
            description: v.description,
            category: v.category,
            priority: v.priority,
            estimateMinutes: v.estimateMinutes ? Number(v.estimateMinutes) : undefined,
            dueAt: v.dueAt ? endOfLocalDay(v.dueAt) : undefined,
            columnId: v.columnId || undefined,
            labelIds,
            ...links,
          };
    },
    onSave: async (value) => {
      if (!editing) return apiSend('POST', '/tasks', value);
      await apiSend('PATCH', `/tasks/${editing.id}`, value);
      // A different column is a move, which also brings status and ordering along.
      if (chosenColumn.current && chosenColumn.current !== editing.columnId) {
        await apiSend('POST', `/tasks/${editing.id}/move`, { columnId: chosenColumn.current });
      }
      return undefined;
    },
    onDone: () => {
      toast.success(editing ? 'Task updated' : 'Task added');
      announceChange();
      onOpenChange(false);
    },
  });

  async function addLabel(): Promise<void> {
    const name = newLabel.trim();
    if (!name) return;
    try {
      const created = await apiSend<{ id: string; name: string; tone: string }>(
        'POST',
        '/tasks/labels',
        { name },
      );
      setLabels((current) => [...current, created]);
      setLabelIds((current) => [...current, created.id]);
      setNewLabel('');
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not add that label.');
    }
  }

  async function remove(): Promise<void> {
    if (!editing) return;
    try {
      await apiSend('DELETE', `/tasks/${editing.id}`);
      toast.success('Task deleted');
      announceChange();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not delete that task.');
      setConfirming(false);
    }
  }

  const toggleLabel = (id: string): void =>
    setLabelIds((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );

  return (
    <FormDialog
      open
      wide
      onOpenChange={onOpenChange}
      title={editing ? 'Edit task' : 'Add a task'}
      submitLabel={editing ? 'Save' : 'Add task'}
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Task" htmlFor="task-title" error={f.errors.title?.message}>
        <Input
          id="task-title"
          autoFocus
          placeholder="Prepare Amazon LP answers"
          {...f.register('title')}
        />
      </FormField>

      <FormField label="Notes" htmlFor="task-notes">
        <Textarea id="task-notes" rows={2} {...f.register('description')} />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Priority" htmlFor="task-priority">
          <select id="task-priority" className={selectClass} {...f.register('priority')}>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {TASK_PRIORITY_LABELS[p].label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Category" htmlFor="task-category">
          <select id="task-category" className={selectClass} {...f.register('category')}>
            {TASK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {TASK_CATEGORY_LABELS[c].label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField
          label="Estimate (minutes)"
          htmlFor="task-estimate"
          error={f.errors.estimateMinutes?.message}
        >
          <Input
            id="task-estimate"
            inputMode="numeric"
            placeholder="45"
            {...f.register('estimateMinutes')}
          />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Due" htmlFor="task-due" error={f.errors.dueAt?.message}>
          <Input id="task-due" type="date" {...f.register('dueAt')} />
        </FormField>
        <FormField label="Column" htmlFor="task-column">
          <select id="task-column" className={selectClass} {...f.register('columnId')}>
            {board.columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Company" htmlFor="task-company">
          <select id="task-company" className={selectClass} {...f.register('companyId')}>
            <option value="">None</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Application" htmlFor="task-application">
          <select id="task-application" className={selectClass} {...f.register('applicationId')}>
            <option value="">None</option>
            {applications.map((a) => (
              <option key={a.id} value={a.id}>
                {a.opportunity.company.name} · {a.opportunity.title}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Topic" htmlFor="task-topic">
          <select id="task-topic" className={selectClass} {...f.register('topicId')}>
            <option value="">None</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {humanise(t.category)} · {t.name}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-[13px] font-medium text-text">Labels</legend>
        <div className="flex flex-wrap gap-2">
          {labels.map((label) => (
            <label
              key={label.id}
              className="transition-ui flex cursor-pointer items-center gap-2 rounded-control border border-border px-2.5 py-1.5 text-xs text-text hover:bg-surface-hover has-[:checked]:border-primary has-[:checked]:bg-accent-surface"
            >
              <input
                type="checkbox"
                className="accent-primary"
                checked={labelIds.includes(label.id)}
                onChange={() => toggleLabel(label.id)}
              />
              {label.name}
            </label>
          ))}
          <div className="flex items-center gap-1.5">
            <Input
              aria-label="New label"
              placeholder="New label"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addLabel();
                }
              }}
              className="h-8 w-32 text-xs"
            />
            <Button type="button" size="sm" variant="secondary" onClick={() => void addLabel()}>
              <Plus className="size-3.5" aria-hidden />
              Add
            </Button>
          </div>
        </div>
      </fieldset>

      {editing ? (
        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          {confirming ? (
            <Button type="button" size="sm" variant="danger" onClick={() => void remove()}>
              Confirm delete
            </Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)}>
              <Trash2 className="size-3.5" aria-hidden />
              Delete task
            </Button>
          )}
        </div>
      ) : null}
    </FormDialog>
  );
}
