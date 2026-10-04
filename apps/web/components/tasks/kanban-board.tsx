'use client';

import * as React from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal, Plus } from 'lucide-react';
import { TASK_CATEGORY_LABELS, TASK_PRIORITY_LABELS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { ApiRequestError, apiSend } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/shared/icon';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { TaskCheckbox } from './task-row';
import { companyOf, type ColumnRow, type TaskRow } from './types';

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

/** A short, stable fingerprint of the server's board, so the local copy resets when it changes. */
export function boardSignature(columns: ColumnRow[]): string {
  const text = JSON.stringify(columns);
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return `${text.length}:${hash}`;
}

export interface KanbanHandlers {
  onOpenTask: (task: TaskRow) => void;
  onAddTask: (column: ColumnRow) => void;
  onEditColumn: (column: ColumnRow) => void;
  onDeleteColumn: (column: ColumnRow) => void;
}

/**
 * The weekly board (UI §25, FR-050, FR-053).
 *
 * Drag with a mouse or a finger (a short press on touch, so scrolling still
 * works), or with the keyboard: Space lifts a card, the arrows move it, Space
 * drops it. Enter opens it. While dragging, the board is a local copy that moves
 * under the pointer; on drop, the server is told which cards the task landed
 * between and works out the order itself, then the real board replaces the copy.
 */
export function KanbanBoard({
  columns: serverColumns,
  handlers,
}: {
  columns: ColumnRow[];
  handlers: KanbanHandlers;
}): React.ReactElement {
  const [columns, setColumnsState] = React.useState(serverColumns);
  // The handlers below can run several times between renders (keys arrive faster than
  // React re-renders), so they read the latest board from a ref rather than from the
  // render they happened to be created in. A stale read here once made a drop look like
  // "nothing moved" and skipped the save.
  const latest = React.useRef(serverColumns);
  const setColumns = (next: ColumnRow[]): void => {
    latest.current = next;
    setColumnsState(next);
  };
  const [active, setActive] = React.useState<TaskRow | null>(null);
  const origin = React.useRef<{ columnId: string; index: number } | null>(null);
  const draggedAt = React.useRef(0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Space picks up and drops; Enter is left free to open the card.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  );

  const findColumn = (id: UniqueIdentifier): ColumnRow | undefined =>
    latest.current.find((c) => c.id === id) ??
    latest.current.find((c) => c.tasks.some((t) => t.id === id));
  const taskTitle = (id: UniqueIdentifier): string =>
    latest.current.flatMap((c) => c.tasks).find((t) => t.id === id)?.title ?? 'task';

  function onDragStart(event: DragStartEvent): void {
    const column = findColumn(event.active.id);
    const task = column?.tasks.find((t) => t.id === event.active.id) ?? null;
    setActive(task);
    origin.current = column
      ? { columnId: column.id, index: column.tasks.findIndex((t) => t.id === event.active.id) }
      : null;
  }

  function onDragOver(event: DragOverEvent): void {
    const { active: dragged, over } = event;
    if (!over) return;
    const from = findColumn(dragged.id);
    const to = findColumn(over.id);
    if (!from || !to || from.id === to.id) return;

    const moving = from.tasks.find((t) => t.id === dragged.id);
    if (!moving) return;
    const overIndex = to.tasks.findIndex((t) => t.id === over.id);
    const insertAt = overIndex >= 0 ? overIndex : to.tasks.length;
    setColumns(
      latest.current.map((c) => {
        if (c.id === from.id) return { ...c, tasks: c.tasks.filter((t) => t.id !== dragged.id) };
        if (c.id === to.id) {
          return {
            ...c,
            tasks: [...c.tasks.slice(0, insertAt), moving, ...c.tasks.slice(insertAt)],
          };
        }
        return c;
      }),
    );
  }

  async function onDragEnd(event: DragEndEvent): Promise<void> {
    const { active: dragged, over } = event;
    draggedAt.current = Date.now();
    setActive(null);
    const start = origin.current;
    origin.current = null;

    if (!over || !start) {
      setColumns(serverColumns);
      return;
    }
    const column = findColumn(dragged.id);
    if (!column) return;

    let tasks = column.tasks;
    const oldIndex = tasks.findIndex((t) => t.id === dragged.id);
    const overIsColumn = over.id === column.id;
    const newIndex = overIsColumn ? tasks.length - 1 : tasks.findIndex((t) => t.id === over.id);
    if (newIndex >= 0 && oldIndex !== newIndex) {
      tasks = arrayMove(tasks, oldIndex, newIndex);
      setColumns(latest.current.map((c) => (c.id === column.id ? { ...c, tasks } : c)));
    }

    const index = tasks.findIndex((t) => t.id === dragged.id);
    if (column.id === start.columnId && index === start.index) {
      // Dropped where it was: make sure the board shows exactly what the server has.
      setColumns(serverColumns);
      return;
    }

    try {
      await apiSend('POST', `/tasks/${String(dragged.id)}/move`, {
        columnId: column.id,
        beforeId: tasks[index - 1]?.id,
        afterId: tasks[index + 1]?.id,
      });
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not move that card.');
      setColumns(serverColumns);
    } finally {
      announceChange();
    }
  }

  const columnName = (id: UniqueIdentifier): string => findColumn(id)?.name ?? 'the board';

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={(e) => void onDragEnd(e)}
      onDragCancel={() => {
        setActive(null);
        setColumns(serverColumns);
      }}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            'To pick up a task, press space. Use the arrow keys to move it between and within columns, space to drop it, escape to cancel. Press enter to open it instead.',
        },
        announcements: {
          onDragStart: ({ active: a }) => `Picked up ${taskTitle(a.id)}.`,
          onDragOver: ({ active: a, over }) =>
            over ? `${taskTitle(a.id)} is over ${columnName(over.id)}.` : undefined,
          onDragEnd: ({ active: a, over }) =>
            over
              ? `Dropped ${taskTitle(a.id)} in ${columnName(over.id)}.`
              : `Dropped ${taskTitle(a.id)}.`,
          onDragCancel: ({ active: a }) => `Moving ${taskTitle(a.id)} was cancelled.`,
        },
      }}
    >
      <div
        role="group"
        aria-label="Board columns"
        // relative: visually-hidden text inside is absolutely positioned and would otherwise be
        // placed against the page, escaping this scroller and stretching the page sideways.
        className="relative grid auto-cols-[minmax(13.5rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2"
      >
        {columns.map((column, index) => (
          <ColumnView
            key={column.id}
            column={column}
            index={index}
            total={columns.length}
            allColumns={columns}
            handlers={handlers}
            suppressClick={() => Date.now() - draggedAt.current < 250}
          />
        ))}
      </div>
      <DragOverlay>
        {active ? <CardBody task={active} onToggle={() => undefined} lifted /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function ColumnView({
  column,
  index,
  total,
  allColumns,
  handlers,
  suppressClick,
}: {
  column: ColumnRow;
  index: number;
  total: number;
  allColumns: ColumnRow[];
  handlers: KanbanHandlers;
  suppressClick: () => boolean;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const over = column.wipLimit !== null && column.tasks.length > column.wipLimit;

  return (
    <section
      aria-label={column.name}
      className="flex min-h-48 min-w-0 flex-col rounded-card border border-border bg-surface-2/60"
    >
      <header className="flex items-center gap-2 px-3 py-2.5">
        <h2 className="truncate text-[13px] font-semibold text-text">{column.name}</h2>
        <span
          className={cn(
            'tabular text-xs',
            over ? 'font-medium text-tone-warning' : 'text-text-muted',
          )}
        >
          {column.tasks.length}
          {column.wipLimit !== null ? ` / ${column.wipLimit}` : ''}
          {over ? ' · over limit' : ''}
        </span>
        {column.isDoneColumn ? <Badge appearance="outline">Done</Badge> : null}
        {column.isTodayColumn ? <Badge appearance="outline">Today</Badge> : null}
        <ColumnMenu
          column={column}
          index={index}
          total={total}
          allColumns={allColumns}
          handlers={handlers}
        />
      </header>

      <SortableContext items={column.tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={cn(
            'transition-ui flex flex-1 flex-col gap-2 rounded-b-card px-2 pb-2',
            isOver && 'bg-accent-surface/60',
          )}
        >
          {column.tasks.map((task) => (
            <SortableCard
              key={task.id}
              task={task}
              onOpen={handlers.onOpenTask}
              suppressClick={suppressClick}
            />
          ))}
          {column.tasks.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-text-muted">
              Nothing here. Drop a card, or add one.
            </p>
          ) : null}
        </div>
      </SortableContext>

      <div className="px-2 pb-2">
        <button
          type="button"
          onClick={() => handlers.onAddTask(column)}
          className="transition-ui flex w-full items-center gap-1.5 rounded-control px-2 py-1.5 text-xs text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus className="size-3.5" aria-hidden />
          Add task
          <span className="sr-only"> to {column.name}</span>
        </button>
      </div>
    </section>
  );
}

function SortableCard({
  task,
  onOpen,
  suppressClick,
}: {
  task: TaskRow;
  onOpen: (task: TaskRow) => void;
  suppressClick: () => boolean;
}): React.ReactElement {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });

  async function toggle(done: boolean): Promise<void> {
    try {
      await apiSend('POST', `/tasks/${task.id}/complete`, { done });
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not update that task.');
    } finally {
      announceChange();
    }
  }

  return (
    <div
      ref={setNodeRef}
      // dnd-kit positions a card with a transform computed on every pointer move, which no
      // class can express; this is the one inline style in the product.
      // eslint-disable-next-line no-restricted-syntax
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-label={`${task.title}. Press space to move, enter to open.`}
      onKeyDown={(event) => {
        listeners?.onKeyDown?.(event);
        if (event.key === 'Enter' && !event.defaultPrevented) onOpen(task);
      }}
      onClick={() => {
        if (!suppressClick()) onOpen(task);
      }}
      className={cn(
        'cursor-grab rounded-card outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring',
        isDragging && 'opacity-40',
      )}
    >
      <CardBody task={task} onToggle={toggle} />
    </div>
  );
}

/** A card (UI §25): title, company, category and estimate, priority, due date and labels. */
function CardBody({
  task,
  onToggle,
  lifted = false,
}: {
  task: TaskRow;
  onToggle: (done: boolean) => Promise<void> | void;
  lifted?: boolean;
}): React.ReactElement {
  const done = task.status === 'DONE';
  const category = TASK_CATEGORY_LABELS[task.category];
  const company = companyOf(task);
  const [now] = React.useState(() => Date.now());
  const overdue = !done && task.dueAt !== null && new Date(task.dueAt).getTime() < now;

  return (
    <article
      className={cn(
        'flex flex-col gap-2 rounded-card border border-border bg-surface p-2.5 shadow-card',
        lifted && 'shadow-overlay',
        done && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2">
        {/* Pressing the box must tick the task, not begin a drag. */}
        <span
          className="pt-0.5"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <TaskCheckbox
            checked={done}
            onChange={(next) => void onToggle(next)}
            label={`${done ? 'Reopen' : 'Complete'}: ${task.title}`}
          />
        </span>
        <p
          className={cn(
            'min-w-0 flex-1 text-[13px] leading-snug font-medium',
            done ? 'text-text-muted line-through' : 'text-text',
          )}
        >
          {task.title}
        </p>
      </div>

      {company ? <p className="truncate text-xs text-text-secondary">{company}</p> : null}

      <div className="tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1">
          <Icon name={category.icon} className="size-3" />
          {category.label}
        </span>
        {task.estimateMinutes ? <span>{formatDuration(task.estimateMinutes)}</span> : null}
        {task.dueAt ? (
          <span className={cn(overdue && 'font-medium text-tone-danger')}>
            {overdue ? 'Overdue · ' : 'Due '}
            {formatDate(new Date(task.dueAt))}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <StatusBadge status={TASK_PRIORITY_LABELS[task.priority]} />
        {task.labels.map((label) => (
          <Badge key={label.id} appearance="outline">
            {label.name}
          </Badge>
        ))}
      </div>
    </article>
  );
}

function ColumnMenu({
  column,
  index,
  total,
  allColumns,
  handlers,
}: {
  column: ColumnRow;
  index: number;
  total: number;
  allColumns: ColumnRow[];
  handlers: KanbanHandlers;
}): React.ReactElement {
  async function act(run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : 'Could not change that column.',
      );
    } finally {
      announceChange();
    }
  }

  const reorder = (from: number, to: number): Promise<unknown> => {
    const ids = allColumns.map((c) => c.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved as string);
    return apiSend('POST', '/tasks/columns/reorder', { ids });
  };

  const item =
    'transition-ui flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[13px] text-text outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-hover';

  return (
    // Not modal: a modal menu locks the page while it closes, which leaves a dialog opened
    // from a menu item briefly unclickable.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`${column.name} column options`}
          className="transition-ui ml-auto flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-ring"
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 w-60 rounded-card border border-border bg-surface-overlay p-1 shadow-overlay"
        >
          <DropdownMenu.Item className={item} onSelect={() => handlers.onEditColumn(column)}>
            Rename or set a limit
          </DropdownMenu.Item>
          <DropdownMenu.CheckboxItem
            className={item}
            checked={column.isDoneColumn}
            onCheckedChange={(checked) =>
              void act(() =>
                apiSend('PATCH', `/tasks/columns/${column.id}`, { isDoneColumn: checked }),
              )
            }
          >
            Cards here count as done
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.CheckboxItem
            className={item}
            checked={column.isTodayColumn}
            onCheckedChange={(checked) =>
              void act(() =>
                apiSend('PATCH', `/tasks/columns/${column.id}`, { isTodayColumn: checked }),
              )
            }
          >
            Cards here show on Today
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={item}
            disabled={index === 0}
            onSelect={() => void act(() => reorder(index, index - 1))}
          >
            Move left
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={item}
            disabled={index === total - 1}
            onSelect={() => void act(() => reorder(index, index + 1))}
          >
            Move right
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={cn(item, 'text-tone-danger')}
            disabled={total <= 1}
            onSelect={() => handlers.onDeleteColumn(column)}
          >
            Delete column
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
