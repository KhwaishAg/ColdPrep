import * as React from 'react';
import type { ValueProvenance } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { AiMark } from '@/components/ai/ai-mark';

/**
 * A number on a dashboard.
 *
 * UI 5 asks for metrics that are "large but elegant" and for the value to read
 * more strongly than its label while the label stays scannable — so the value
 * is 700 at 22px with tabular figures, and the label is an 11px eyebrow above
 * it. The figures matter: lining tabular numerals keep a row of metrics on a
 * shared baseline and stop a counter changing width as it updates.
 *
 * FR-073 is enforced here rather than left to each caller. A value the student
 * entered and a value a model estimated look different, always.
 */
export interface MetricProps {
  label: string;
  value: string | number;
  /** Shown after the value at label weight, e.g. "of 24" or "%". */
  unit?: string;
  /** UI 29 / FR-073: what produced this number. */
  hint?: string;
  provenance?: ValueProvenance;
  size?: 'md' | 'lg';
  className?: string;
}

export function Metric({
  label,
  value,
  unit,
  hint,
  provenance = 'DERIVED',
  size = 'md',
  className,
}: MetricProps): React.ReactElement {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <div className="flex items-center gap-1.5">
        <span className="eyebrow">{label}</span>
        {/* FR-073: an estimate is marked, never passed off as a recorded fact. */}
        {provenance === 'AI_ESTIMATED' ? <AiMark size="xs" label="Estimated" /> : null}
      </div>

      <div className="flex items-baseline gap-1">
        <span
          className={cn(
            'tabular font-bold text-text',
            size === 'lg' ? 'text-[28px] leading-8' : 'text-[22px] leading-7',
          )}
        >
          {value}
        </span>
        {unit ? <span className="text-xs font-medium text-text-secondary">{unit}</span> : null}
      </div>

      {hint ? <span className="text-[11px] leading-4 text-text-muted">{hint}</span> : null}
    </div>
  );
}

/**
 * A row of metrics sharing one surface, divided by hairlines.
 *
 * This is the alternative to four separate cards: UI 2 calls out cards inside
 * cards, and a divided strip reads as one object rather than four competing
 * ones.
 */
export function MetricStrip({
  className,
  children,
  columns = 4,
}: {
  className?: string;
  children: React.ReactNode;
  columns?: 2 | 3 | 4 | 5;
}): React.ReactElement {
  return (
    <div
      className={cn(
        'grid rounded-card border border-border bg-surface',
        'divide-x divide-y divide-border',
        // Two per row on a phone, full width from `md` (UI 34).
        'grid-cols-2 md:divide-y-0',
        columns === 2 && 'md:grid-cols-2',
        columns === 3 && 'md:grid-cols-3',
        columns === 4 && 'md:grid-cols-4',
        columns === 5 && 'md:grid-cols-5',
        className,
      )}
    >
      {React.Children.map(children, (child, index) => (
        <div key={index} className="p-4">
          {child}
        </div>
      ))}
    </div>
  );
}

/**
 * A thin progress bar for preparation and readiness (UI 10, UI 16, UI 26).
 *
 * The value is always written beside the bar: a bar alone communicates by
 * length and colour, which UI 46 does not allow on its own.
 */
export function ProgressBar({
  value,
  label,
  toneClass = 'bg-primary',
  className,
}: {
  value: number;
  label?: string;
  toneClass?: string;
  className?: string;
}): React.ReactElement {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label ? (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs text-text-secondary">{label}</span>
          <span className="tabular text-xs font-medium text-text">{clamped}%</span>
        </div>
      ) : null}

      <div
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? 'Progress'}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
      >
        <div className={cn('transition-ui h-full rounded-full', toneClass, widthClass(clamped))} />
      </div>
    </div>
  );
}

/**
 * Widths as literal classes, in 5% steps.
 *
 * An inline style would be the obvious way to do this, but the product keeps
 * one styling mechanism — and Tailwind only emits classes it can see in the
 * source, so a template string would compile to nothing. 5% granularity is
 * finer than the eye reads on a 1.5px bar.
 */
const PROGRESS_WIDTHS = [
  'w-0',
  'w-[5%]',
  'w-[10%]',
  'w-[15%]',
  'w-[20%]',
  'w-[25%]',
  'w-[30%]',
  'w-[35%]',
  'w-[40%]',
  'w-[45%]',
  'w-[50%]',
  'w-[55%]',
  'w-[60%]',
  'w-[65%]',
  'w-[70%]',
  'w-[75%]',
  'w-[80%]',
  'w-[85%]',
  'w-[90%]',
  'w-[95%]',
  'w-full',
] as const;

function widthClass(percent: number): string {
  return PROGRESS_WIDTHS[Math.round(Math.max(0, Math.min(100, percent)) / 5)] ?? 'w-0';
}
