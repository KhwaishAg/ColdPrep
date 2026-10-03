'use client';

import * as React from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { DataState, type DataStatus } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import type { EmptyStateProps } from '@/components/shared/empty-state';
import { apiSend } from '@/lib/api';
import { toast } from '@/components/shared/toaster';

/**
 * One section of the profile: a list of rows with add, edit and delete.
 *
 * Delete is a two-step control inline on the row rather than a modal: it is
 * reversible-feeling enough for a profile entry, and a dialog per delete would
 * push a core action past the three steps NFR-011 allows.
 */
export function EntityList<T extends { id: string }>({
  title,
  iconName,
  status,
  rows,
  empty,
  onAdd,
  onEdit,
  deletePath,
  noun,
  onChanged,
  addLabel = 'Add',
  renderRow,
  onRetry,
}: {
  title: string;
  iconName: string;
  status: DataStatus;
  rows: T[] | null;
  empty: EmptyStateProps;
  onAdd: () => void;
  onEdit?: (row: T) => void;
  deletePath: string;
  noun: string;
  onChanged: () => void;
  addLabel?: string;
  renderRow: (row: T) => React.ReactNode;
  onRetry: () => void;
}): React.ReactElement {
  const [confirming, setConfirming] = React.useState<string | null>(null);

  async function remove(id: string): Promise<void> {
    try {
      await apiSend('DELETE', `${deletePath}/${id}`);
      toast.success(`${noun} removed`);
      onChanged();
    } catch {
      toast.error(`Could not remove that ${noun.toLowerCase()}. Try again.`);
    } finally {
      setConfirming(null);
    }
  }

  return (
    <Section
      title={title}
      iconName={iconName}
      meta={rows ? String(rows.length) : undefined}
      action={
        <Button size="sm" variant="ghost" onClick={onAdd}>
          <Plus className="size-3.5" aria-hidden />
          {addLabel}
        </Button>
      }
    >
      <DataState
        status={status}
        data={rows}
        loading={<SkeletonRows rows={2} withAvatar={false} />}
        empty={{ ...empty, action: empty.action ?? { label: addLabel, onClick: onAdd } }}
        error={{ onRetry }}
      >
        {(items) =>
          items.map((row) => (
            <SectionRow key={row.id} className="items-start">
              <div className="min-w-0 flex-1">{renderRow(row)}</div>
              <div className="flex shrink-0 items-center gap-0.5">
                {onEdit ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${noun.toLowerCase()}`}
                    onClick={() => onEdit(row)}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                  </Button>
                ) : null}
                {confirming === row.id ? (
                  <Button size="sm" variant="danger" onClick={() => void remove(row.id)}>
                    Confirm delete
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${noun.toLowerCase()}`}
                    onClick={() => setConfirming(row.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </Button>
                )}
              </div>
            </SectionRow>
          ))
        }
      </DataState>
    </Section>
  );
}
