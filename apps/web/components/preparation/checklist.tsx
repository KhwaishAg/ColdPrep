'use client';

import * as React from 'react';
import { Plus, Square, SquareCheck, X } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SectionRow } from '@/components/layout/section';
import { toast } from '@/components/shared/toaster';
import { cn } from '@/lib/utils';
import type { ChecklistRow } from './types';

/**
 * A plan's checklist (UI 16): tick things off, add your own, remove what does not apply. Each
 * change is saved as it is made, and `onChanged` reloads whatever shows the plan.
 */
export function Checklist({
  planId,
  items,
  onChanged,
  compact = false,
}: {
  planId: string;
  items: ChecklistRow[];
  onChanged: () => void;
  /** Hides the add field, for a plan shown in passing. */
  compact?: boolean;
}): React.ReactElement {
  const [label, setLabel] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function run(work: () => Promise<unknown>, fallback: string): Promise<boolean> {
    setBusy(true);
    try {
      await work();
      onChanged();
      return true;
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const toggle = (item: ChecklistRow): Promise<boolean> =>
    run(
      () => apiSend('PATCH', `/preparation/checklist/${item.id}`, { isDone: !item.isDone }),
      'Could not update that. Try again.',
    );

  const remove = (item: ChecklistRow): Promise<boolean> =>
    run(() => apiSend('DELETE', `/preparation/checklist/${item.id}`), 'Could not remove that.');

  async function add(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!label.trim()) return;
    const ok = await run(
      () => apiSend('POST', `/preparation/plans/${planId}/checklist`, { label: label.trim() }),
      'Could not add that. Try again.',
    );
    if (ok) setLabel('');
  }

  const done = items.filter((i) => i.isDone).length;

  return (
    <div>
      {items.length === 0 ? (
        <p className="px-4 py-3 text-xs text-text-secondary">
          Nothing on the list. Add what you want to be sure of before the day.
        </p>
      ) : (
        <>
          <p className="sr-only" role="status">
            {done} of {items.length} done
          </p>
          <div>
            {items.map((item) => (
              <SectionRow key={item.id} className="group">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.isDone}
                  disabled={busy}
                  onClick={() => void toggle(item)}
                  className={cn(
                    'transition-ui flex min-w-0 flex-1 items-start gap-2.5 rounded-control py-0.5 text-left text-[13px]',
                    'focus-visible:outline-2 focus-visible:outline-ring',
                    item.isDone ? 'text-text-muted line-through' : 'text-text',
                  )}
                >
                  {item.isDone ? (
                    <SquareCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  ) : (
                    <Square className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
                  )}
                  <span className="min-w-0">{item.label}</span>
                </button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove “${item.label}”`}
                  disabled={busy}
                  onClick={() => void remove(item)}
                  className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100"
                >
                  <X className="size-3.5" aria-hidden />
                </Button>
              </SectionRow>
            ))}
          </div>
        </>
      )}

      {compact ? null : (
        <form
          onSubmit={(e) => void add(e)}
          className="flex items-center gap-2 border-t border-border-subtle px-4 py-2.5"
        >
          <label htmlFor={`checklist-${planId}`} className="sr-only">
            Add to the checklist
          </label>
          <Input
            id={`checklist-${planId}`}
            value={label}
            maxLength={200}
            placeholder="Add something to check off"
            onChange={(e) => setLabel(e.target.value)}
            className="h-9"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            aria-label="Add to checklist"
            disabled={busy || !label.trim()}
          >
            <Plus className="size-3.5" aria-hidden />
            Add
          </Button>
        </form>
      )}
    </div>
  );
}
