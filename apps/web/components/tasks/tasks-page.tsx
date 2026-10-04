'use client';

import * as React from 'react';
import { Columns3, Plus } from 'lucide-react';
import { useApiResource } from '@/lib/use-api-resource';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/badge';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { ColumnDialog, DeleteColumnDialog, type ColumnDialogTarget } from './column-dialog';
import { KanbanBoard, boardSignature } from './kanban-board';
import { TaskDialog, type TaskDialogTarget } from './task-dialog';
import type { BoardData, ColumnRow } from './types';

/**
 * The weekly board (UI §25, FR-050 to FR-053): Backlog, This Week, Today, In
 * Progress and Done by default, and the student's own columns beyond that.
 *
 * N adds a task from anywhere on the page, which is the keyboard route to quick
 * add (FR-053); a card's own Add button drops it straight into its column.
 */
export function TasksPage(): React.ReactElement {
  const board = useApiResource<BoardData>('/tasks/board');
  const [taskDialog, setTaskDialog] = React.useState<TaskDialogTarget | null>(null);
  const [columnDialog, setColumnDialog] = React.useState<ColumnDialogTarget | null>(null);
  const [deleting, setDeleting] = React.useState<ColumnRow | null>(null);

  const dialogOpen = taskDialog !== null || columnDialog !== null || deleting !== null;
  React.useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      const el = event.target as HTMLElement | null;
      // Not while typing in a field, and not on top of an open dialog.
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
        return;
      if (dialogOpen) return;
      event.preventDefault();
      setTaskDialog({});
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen]);

  const columns = board.data?.columns ?? [];
  const open = columns.reduce((sum, c) => sum + (c.isDoneColumn ? 0 : c.tasks.length), 0);

  return (
    <>
      <PageHeader
        title="Weekly Board"
        subtitle={
          board.data
            ? `${open} ${open === 1 ? 'task' : 'tasks'} open this week.`
            : 'Your week as a board you can drag through.'
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => setColumnDialog({})}>
              <Columns3 className="size-4" aria-hidden />
              Add column
            </Button>
            <Button variant="primary" onClick={() => setTaskDialog({})}>
              <Plus className="size-4" aria-hidden />
              Add task
            </Button>
          </>
        }
      />

      <p className="mb-3 text-xs text-text-muted">
        <Kbd>N</Kbd> adds a task. To move a card with the keyboard, focus it, press <Kbd>Space</Kbd>
        , use the arrow keys, then <Kbd>Space</Kbd> again. <Kbd>Enter</Kbd> opens it.
      </p>

      <DataState
        status={board.status}
        data={board.data}
        loading={<SkeletonRows rows={5} />}
        empty={{
          iconName: 'KanbanSquare',
          title: 'No board yet.',
          description: 'Add a task to get started.',
        }}
        error={{ message: board.error?.message, onRetry: board.reload }}
      >
        {(data) => (
          <KanbanBoard
            // A new key resets the board's local copy whenever the server's differs.
            key={boardSignature(data.columns)}
            columns={data.columns}
            handlers={{
              onOpenTask: (task) => setTaskDialog({ task }),
              onAddTask: (column) => setTaskDialog({ columnId: column.id }),
              onEditColumn: (column) => setColumnDialog({ column }),
              onDeleteColumn: setDeleting,
            }}
          />
        )}
      </DataState>

      <TaskDialog target={taskDialog} onOpenChange={(o) => !o && setTaskDialog(null)} />
      <ColumnDialog target={columnDialog} onOpenChange={(o) => !o && setColumnDialog(null)} />
      <DeleteColumnDialog
        column={deleting}
        firstOtherName={columns.find((c) => c.id !== deleting?.id)?.name ?? null}
        onOpenChange={(o) => !o && setDeleting(null)}
      />
    </>
  );
}
