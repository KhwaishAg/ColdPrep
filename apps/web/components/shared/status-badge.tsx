import * as React from 'react';
import type { StatusDescriptor } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { toneClasses } from '@/lib/tones';
import { Icon } from './icon';

/**
 * UI 46: "Never communicate status using color alone."
 *
 * The spec's own example is purple + calendar icon + "Interview", not just
 * purple. This component is how that rule is kept structurally rather than by
 * remembering: it takes a `StatusDescriptor` — the label, icon and tone that
 * travel together from the shared package — and there is no way to pass a tone
 * without the other two.
 *
 * `compact` hides the text label visually for dense table cells, but keeps it
 * for screen readers and as a tooltip, so the information is never actually
 * lost.
 */
export interface StatusBadgeProps {
  status: StatusDescriptor;
  compact?: boolean;
  className?: string;
}

export function StatusBadge({
  status,
  compact = false,
  className,
}: StatusBadgeProps): React.ReactElement {
  const tone = toneClasses(status.tone);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5',
        'text-[11px] leading-4 font-medium whitespace-nowrap',
        tone.chip,
        className,
      )}
      title={status.hint ?? status.label}
    >
      <Icon name={status.icon} className="size-3 shrink-0" />
      {compact ? <span className="sr-only">{status.label}</span> : status.label}
    </span>
  );
}

/**
 * The same information as a bare icon plus label, for places where a tinted
 * chip would be too much — a timeline entry, a row of metadata.
 */
export function StatusInline({
  status,
  className,
}: {
  status: StatusDescriptor;
  className?: string;
}): React.ReactElement {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs', className)}>
      <Icon name={status.icon} className={cn('size-3.5 shrink-0', toneClasses(status.tone).text)} />
      <span className="text-text-secondary">{status.label}</span>
    </span>
  );
}
