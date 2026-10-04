import * as React from 'react';
import { FIT_BANDS, type FitBand } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { toneClasses } from '@/lib/tones';
import { Icon } from '@/components/shared/icon';

export interface FitSummaryRow {
  id: string;
  score: number | null;
  band: FitBand | null;
  createdAt: string;
}

/**
 * A fit as a band and a number, never colour alone (UI 46).
 *
 * The band's icon, its name and the percentage always travel together. `compact`
 * is for pipeline cards (UI 18), where only the icon and "Fit 82%" are visible
 * and the band name is for screen readers and the tooltip.
 */
export function FitBadge({
  score,
  band,
  compact = false,
  className,
}: {
  score: number | null;
  band: FitBand | null;
  compact?: boolean;
  className?: string;
}): React.ReactElement | null {
  if (score === null || band === null) return null;
  const status = FIT_BANDS[band];
  const tone = toneClasses(status.tone);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5',
        'text-[11px] leading-4 font-medium whitespace-nowrap',
        tone.chip,
        className,
      )}
      title={`${status.label}. ${status.hint ?? ''}`.trim()}
    >
      <Icon name={status.icon} className="size-3 shrink-0" />
      {compact ? (
        <>
          <span className="tabular">Fit {score}%</span>
          <span className="sr-only">, {status.label}</span>
        </>
      ) : (
        <>
          {status.label}
          <span className="tabular">· {score}% match</span>
        </>
      )}
    </span>
  );
}
