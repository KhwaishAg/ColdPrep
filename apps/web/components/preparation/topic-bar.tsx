import * as React from 'react';
import { formatDuration } from '@/lib/format';
import { ProgressBar } from '@/components/shared/metric';
import { cn } from '@/lib/utils';

/**
 * One line of a plan: the topic (or category), a bar, and the time behind it. The percent is
 * always written beside the bar and the minutes under it, so nothing rests on length alone
 * (UI 46), and the figure can be checked against what was studied (FR-054).
 */
export function TopicBar({
  label,
  progress,
  loggedMinutes,
  targetMinutes,
  className,
  trailing,
}: {
  label: string;
  progress: number;
  loggedMinutes: number;
  targetMinutes: number;
  className?: string;
  trailing?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <ProgressBar
        value={progress}
        label={label}
        toneClass={progress >= 100 ? 'bg-success' : 'bg-primary'}
      />
      <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
        <span className="tabular">
          {formatDuration(loggedMinutes)} of {formatDuration(targetMinutes)}
        </span>
        {trailing}
      </div>
    </div>
  );
}
