import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * UI 37: "Never show blank screens."
 *
 * A skeleton here mirrors the shape of what is coming — a metric row looks like
 * a metric row, a table looks like a table — so the layout does not jump when
 * the data lands. A generic grey box would still shift everything.
 *
 * The shimmer is a slow opacity pulse rather than a travelling gradient: UI 35
 * rules out animated gradients, and this reads as calm at 11 PM (UI 42).
 */
export function Skeleton({ className, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      aria-hidden
      className={cn('animate-pulse rounded-[5px] bg-surface-2', className)}
      {...props}
    />
  );
}

/** A line of text. `w` is a Tailwind width class, so lines can be ragged. */
export function SkeletonText({
  w = 'w-32',
  className,
}: {
  w?: string;
  className?: string;
}): React.ReactElement {
  return <Skeleton className={cn('h-3', w, className)} />;
}

/** Rows for a list or table (UI 37: application tables, email threads). */
export function SkeletonRows({
  rows = 5,
  withAvatar = true,
}: {
  rows?: number;
  withAvatar?: boolean;
}): React.ReactElement {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-3 border-b border-border-subtle px-4 py-3 last:border-b-0"
        >
          {withAvatar ? <Skeleton className="size-8 rounded-[7px]" /> : null}
          <div className="flex flex-1 flex-col gap-1.5">
            {/* Ragged widths, so a loading list does not look like a barcode. */}
            <SkeletonText w={index % 3 === 0 ? 'w-48' : index % 3 === 1 ? 'w-36' : 'w-44'} />
            <SkeletonText w="w-24" className="h-2.5 opacity-70" />
          </div>
          <Skeleton className="h-5 w-16 rounded-chip" />
        </div>
      ))}
    </div>
  );
}

/** The dashboard metric strip (UI 37: dashboard metrics). */
export function SkeletonMetrics({ count = 4 }: { count?: number }): React.ReactElement {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="grid grid-cols-2 divide-x divide-y divide-border rounded-card border border-border bg-surface md:grid-cols-4 md:divide-y-0"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex flex-col gap-2 p-4">
          <SkeletonText w="w-20" className="h-2.5" />
          <Skeleton className="h-7 w-12" />
        </div>
      ))}
    </div>
  );
}

/**
 * A chart panel (UI 37: analytics). The varied bar heights are fixed classes
 * rather than inline styles, so the whole product keeps one styling mechanism.
 */
const CHART_BAR_HEIGHTS = ['h-12', 'h-18', 'h-9', 'h-22', 'h-15', 'h-24', 'h-13', 'h-20'] as const;

export function SkeletonChart({ className }: { className?: string }): React.ReactElement {
  return (
    <div role="status" aria-label="Loading" className={cn('flex items-end gap-2 p-4', className)}>
      {CHART_BAR_HEIGHTS.map((height, index) => (
        <Skeleton key={index} className={cn('flex-1 rounded-t-[3px] rounded-b-none', height)} />
      ))}
    </div>
  );
}
