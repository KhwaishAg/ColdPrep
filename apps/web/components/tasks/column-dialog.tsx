'use client';

import * as React from 'react';
import { columnSchema } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { Input } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import type { ColumnRow } from './types';

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

export interface ColumnDialogTarget {
  /** Present when editing; absent when adding. */
  column?: ColumnRow;
}

/** Add a column, or rename one and set its soft work-in-progress limit (FR-050). */
export function ColumnDialog({
  target,
  onOpenChange,
}: {
  target: ColumnDialogTarget | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  return target ? <Form target={target} onOpenChange={onOpenChange} /> : null;
}

function Form({
  target,
  onOpenChange,
}: {
  target: ColumnDialogTarget;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const column = target.column;
  const f = useEntityForm({
    schema: columnSchema,
    defaults: {
      name: column?.name ?? '',
      wipLimit: column?.wipLimit ? String(column.wipLimit) : '',
    },
    build: (v) => ({ name: v.name, wipLimit: v.wipLimit ? Number(v.wipLimit) : undefined }),
    onSave: (value) =>
      column
        ? apiSend('PATCH', `/tasks/columns/${column.id}`, {
            name: value.name,
            wipLimit: value.wipLimit ?? null,
          })
        : apiSend('POST', '/tasks/columns', value),
    onDone: () => {
      toast.success(column ? 'Column updated' : 'Column added');
      announceChange();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={column ? 'Edit column' : 'Add a column'}
      submitLabel={column ? 'Save' : 'Add column'}
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Name" htmlFor="col-name" error={f.errors.name?.message}>
        <Input id="col-name" autoFocus placeholder="Waiting on others" {...f.register('name')} />
      </FormField>
      <FormField
        label="Limit"
        htmlFor="col-limit"
        hint="Optional. A gentle warning when a column holds more than this; nothing is blocked."
        error={f.errors.wipLimit?.message}
      >
        <Input id="col-limit" inputMode="numeric" placeholder="3" {...f.register('wipLimit')} />
      </FormField>
    </FormDialog>
  );
}

/** Confirms deleting a column, saying where its cards go (they are never deleted with it). */
export function DeleteColumnDialog({
  column,
  firstOtherName,
  onOpenChange,
}: {
  column: ColumnRow | null;
  firstOtherName: string | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  if (!column) return null;

  async function remove(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    try {
      await apiSend('DELETE', `/tasks/columns/${(column as ColumnRow).id}`);
      toast.success('Column deleted');
      announceChange();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not delete that column.');
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={`Delete “${column.name}”?`}
      description={
        column.tasks.length > 0
          ? `Its ${column.tasks.length} ${column.tasks.length === 1 ? 'card moves' : 'cards move'} to ${firstOtherName ?? 'another column'}. Nothing is deleted with it.`
          : 'It is empty, so nothing moves.'
      }
      submitLabel="Delete column"
      onSubmit={(e) => void remove(e)}
      pending={pending}
      error={error}
    >
      <p className="text-xs text-text-secondary">
        This cannot be undone, but you can add the column again any time.
      </p>
    </FormDialog>
  );
}
