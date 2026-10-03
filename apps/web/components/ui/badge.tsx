import * as React from 'react';
import type { Tone } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { toneClasses } from '@/lib/tones';

/**
 * UI 31: "Do not make every piece of information a colorful pill." So a badge
 * is small, low-contrast and uppercase-free, and the default is the neutral
 * tone. A tone is passed only when the status genuinely carries one.
 *
 * Status badges go through `StatusBadge` instead, which enforces the icon and
 * label that UI 46 requires alongside the colour.
 */
export interface BadgeProps extends React.ComponentProps<'span'> {
  tone?: Tone;
  /** `soft` is a tinted chip; `outline` is a hairline for secondary metadata. */
  appearance?: 'soft' | 'outline';
}

export function Badge({
  className,
  tone = 'neutral',
  appearance = 'soft',
  ...props
}: BadgeProps): React.ReactElement {
  return (
    <span
      data-slot="badge"
      className={cn(
        'inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5',
        'text-[11px] leading-4 font-medium whitespace-nowrap',
        "[&_svg:not([class*='size-'])]:size-3",
        appearance === 'soft'
          ? toneClasses(tone).chip
          : cn('border border-border bg-surface', toneClasses(tone).text),
        className,
      )}
      {...props}
    />
  );
}

/**
 * A keyboard hint, used by the command palette trigger and shortcut rows
 * (UI 8). Monospaced and bordered so it reads as a key, not as text.
 */
export function Kbd({ className, ...props }: React.ComponentProps<'kbd'>): React.ReactElement {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 border-border bg-surface-2 text-text-muted',
        'items-center justify-center rounded-[5px] border px-1.5',
        'font-mono text-[10px] font-medium',
        className,
      )}
      {...props}
    />
  );
}
