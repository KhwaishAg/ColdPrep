'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { PRIORITY_ORDER, TASK_PRIORITY_LABELS, type TaskPriority } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { PageHeader } from '@/components/layout/page-header';
import { Section } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataState } from '@/components/shared/data-state';
import { SuggestedToday } from '@/components/preparation/suggested-today';
import { ProgressBar } from '@/components/shared/metric';
import { SkeletonRows } from '@/components/shared/skeleton';
import { toast } from '@/components/shared/toaster';
import { TaskRowItem } from './task-row';
import { TaskDialog, type TaskDialogTarget } from './task-dialog';
import { endOfLocalDay, localDateInput, type TaskRow, type TodayData } from './types';

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

const selectClass =
  'h-10 rounded-control border border-border bg-surface px-2 text-[13px] text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/** Ticks a task off or reopens it, then tells every open view to refresh. */
export async function setTaskDone(id: string, done: boolean): Promise<void> {
  try {
    await apiSend('POST', `/tasks/${id}/complete`, { done });
  } catch (error) {
    toast.error(error instanceof ApiRequestError ? error.message : 'Could not update that task.');
    throw error;
  } finally {
    announceChange();
  }
}

/**
 * Today (UI §24, FR-052): extremely focused. The date, how far through the day's
 * tasks the student is, and the tasks grouped by how much they matter, with
 * overdue work at the top of its group. A single field adds a task for today.
 */
export function TodayPage(): React.ReactElement {
  const [timeZone] = React.useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const today = useApiResource<TodayData>(`/tasks/today?tz=${encodeURIComponent(timeZone)}`);
  const [dialog, setDialog] = React.useState<TaskDialogTarget | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  // N jumps to the quick-add field, the same key the board uses for a new task.
  React.useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      const el = event.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
        return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const heading = today.data
    ? new Intl.DateTimeFormat('en-IN', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${today.data.date}T12:00:00Z`))
    : undefined;
  const progress = today.data?.progress;
  const percent = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <>
      <PageHeader
        title="Today"
        subtitle={heading ?? 'Everything due today, grouped by how much it matters.'}
      />

      <DataState
        status={today.status}
        data={today.data ? { today: today.data } : null}
        loading={<SkeletonRows rows={5} />}
        empty={{ iconName: 'CheckSquare', title: '', description: '' }}
        error={{ message: today.error?.message, onRetry: today.reload }}
      >
        {({ today: data }) => (
          <div className="flex flex-col gap-4">
            <Section title="Progress" iconName="Target" padded>
              <div role="status" aria-live="polite">
                <p className="tabular mb-2 text-[13px] text-text">
                  <span className="text-[22px] leading-7 font-bold">{data.progress.done}</span>
                  <span className="text-text-secondary">
                    {' '}
                    / {data.progress.total} tasks complete
                  </span>
                  {data.overdue > 0 ? (
                    <span className="ml-3 text-xs font-medium text-tone-danger">
                      {data.overdue} overdue
                    </span>
                  ) : null}
                </p>
                <ProgressBar value={percent} label="Today's progress" />
              </div>
            </Section>

            <SuggestedToday />

            <QuickAddToday
              inputRef={input}
              onAdded={announceChange}
              onMore={(title) => setDialog({ dueToday: true, title })}
            />

            {data.progress.total === 0 ? (
              <p className="rounded-card border border-border bg-surface px-4 py-8 text-center text-[13px] text-text-secondary">
                Nothing due today. Add something above, or pull a task into your Today column on the
                board.
              </p>
            ) : (
              PRIORITY_ORDER.map((priority) => (
                <Group
                  key={priority}
                  priority={priority}
                  tasks={data.groups[priority]}
                  onOpen={(task) => setDialog({ task })}
                />
              ))
            )}
          </div>
        )}
      </DataState>

      <TaskDialog target={dialog} onOpenChange={(o) => !o && setDialog(null)} />
    </>
  );
}

function Group({
  priority,
  tasks,
  onOpen,
}: {
  priority: TaskPriority;
  tasks: TaskRow[];
  onOpen: (task: TaskRow) => void;
}): React.ReactElement | null {
  if (tasks.length === 0) return null;
  const label = TASK_PRIORITY_LABELS[priority];
  const done = tasks.filter((t) => t.status === 'DONE').length;
  return (
    <Section title={label.label} iconName={label.icon} meta={`${done}/${tasks.length}`}>
      <ul>
        {tasks.map((task) => (
          // Keyed by status so a ticked row starts fresh once the server agrees.
          <TaskRowItem
            key={`${task.id}:${task.status}`}
            task={task}
            onOpen={onOpen}
            onToggle={(done) => setTaskDone(task.id, done)}
          />
        ))}
      </ul>
    </Section>
  );
}

/** One field, one key: a task due today, as soon as it is typed (NFR-011). */
function QuickAddToday({
  inputRef,
  onAdded,
  onMore,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onAdded: () => void;
  onMore: (title: string) => void;
}): React.ReactElement {
  const [title, setTitle] = React.useState('');
  const [priority, setPriority] = React.useState<TaskPriority>('SHOULD_DO');
  const [pending, setPending] = React.useState(false);

  async function add(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const text = title.trim();
    if (!text) return;
    setPending(true);
    try {
      await apiSend('POST', '/tasks', {
        title: text,
        priority,
        dueAt: endOfLocalDay(localDateInput(new Date().toISOString())),
      });
      setTitle('');
      toast.success('Task added');
      onAdded();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not add that task.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void add(e)}
      className="flex flex-wrap items-center gap-2"
      aria-label="Add a task for today"
    >
      <label htmlFor="today-quick" className="sr-only">
        Add a task for today
      </label>
      <Input
        id="today-quick"
        ref={inputRef}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Add a task for today (press N)"
        className="min-w-48 flex-1"
      />
      <label htmlFor="today-priority" className="sr-only">
        Priority
      </label>
      <select
        id="today-priority"
        value={priority}
        onChange={(e) => setPriority(e.target.value as TaskPriority)}
        className={selectClass}
      >
        {PRIORITY_ORDER.map((p) => (
          <option key={p} value={p}>
            {TASK_PRIORITY_LABELS[p].label}
          </option>
        ))}
      </select>
      <Button type="submit" variant="primary" disabled={pending || !title.trim()}>
        <Plus className="size-4" aria-hidden />
        Add
      </Button>
      <Button type="button" variant="ghost" onClick={() => onMore(title)}>
        More options
      </Button>
    </form>
  );
}
