import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * UI 31: 1px border, 10–12px radius, restrained shadow.
 *
 * `Card` is the plain container. Most of the product uses `Section` instead,
 * which is a card with a header rail and hairline-separated rows — UI 2 calls
 * out "cards inside cards" as a thing to avoid, and a header plus rows covers
 * the cases where a nested card would otherwise be reached for.
 */
export function Card({
  className,
  interactive = false,
  ...props
}: React.ComponentProps<'div'> & { interactive?: boolean }): React.ReactElement {
  return (
    <div
      data-slot="card"
      className={cn(
        'rounded-card border border-border bg-surface',
        interactive &&
          cn(
            'transition-ui cursor-pointer text-left',
            'hover:border-text-muted/40 hover:bg-surface-hover hover:shadow-raised',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          ),
        className,
      )}
      {...props}
    />
  );
}

/** A row inside a card or section. Separated by a hairline, not a gap. */
export function Row({ className, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      data-slot="row"
      className={cn(
        'flex items-center gap-3 border-b border-border-subtle px-4 py-3 last:border-b-0',
        className,
      )}
      {...props}
    />
  );
}
