'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { TASK_CATEGORY_LABELS, TASK_PRIORITY_LABELS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { countdown, formatDuration } from '@/lib/format';
import { AiMark } from '@/components/ai/ai-mark';
import { Icon } from '@/components/shared/icon';
import { StatusBadge } from '@/components/shared/status-badge';
import { companyOf, type TaskRow as Task } from './types';

/**
 * The tick box (UI §12). A real checkbox to assistive technology, with a small
 * 220ms pop when it is ticked and nothing else: the completion should feel
 * noticed, not celebrated. The animation is switched off for anyone who has asked
 * for reduced motion.
 */
export function TaskCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}): React.ReactElement {
  const [pop, setPop] = React.useState(false);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        if (!checked) setPop(true);
        onChange(!checked);
      }}
      onAnimationEnd={() => setPop(false)}
      className={cn(
        'transition-ui flex size-5 shrink-0 items-center justify-center rounded-[6px] border',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        checked
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-text-muted/50 bg-surface hover:border-primary',
        pop && 'task-check-pop',
      )}
    >
      {checked ? <Check className="size-3.5" aria-hidden strokeWidth={3} /> : null}
    </button>
  );
}

/**
 * One task as a row, for Today and the dashboard (UI §12, §24): the checkbox, the
 * title, then category, estimate and the company it is about, and how much it
 * matters. Done tasks stay in place, struck through and quieter, so progress
 * reads as progress and an accidental tick can be undone.
 *
 * The box responds at once and the server catches up. The row is keyed by task
 * and status by its parent, so it starts fresh once the answer arrives.
 */
export function TaskRowItem({
  task,
  onToggle,
  onOpen,
  compact = false,
}: {
  task: Task;
  onToggle: (done: boolean) => Promise<void>;
  onOpen?: (task: Task) => void;
  compact?: boolean;
}): React.ReactElement {
  const done = task.status === 'DONE';
  const [local, setLocal] = React.useState<boolean | null>(null);
  const shown = local ?? done;
  const category = TASK_CATEGORY_LABELS[task.category];
  const company = companyOf(task);

  async function toggle(next: boolean): Promise<void> {
    setLocal(next);
    try {
      await onToggle(next);
    } catch {
      setLocal(null);
    }
  }

  return (
    <li className="flex items-start gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
      <span className="pt-0.5">
        <TaskCheckbox
          checked={shown}
          onChange={(next) => void toggle(next)}
          label={`${shown ? 'Reopen' : 'Complete'}: ${task.title}`}
        />
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onOpen?.(task)}
          className={cn(
            'transition-ui block max-w-full truncate text-left text-[13px] font-medium',
            'hover:underline focus-visible:outline-2 focus-visible:outline-ring',
            shown ? 'text-text-muted line-through' : 'text-text',
          )}
        >
          {task.title}
        </button>
        <p
          className={cn(
            'tabular mt-0.5 flex flex-wrap items-center gap-x-2 text-xs',
            shown ? 'text-text-muted' : 'text-text-secondary',
          )}
        >
          <span className="inline-flex items-center gap-1">
            <Icon name={category.icon} className="size-3" />
            {category.label}
          </span>
          {task.estimateMinutes ? <span>{formatDuration(task.estimateMinutes)}</span> : null}
          {task.isAiSuggested ? <AiMark label="Suggested" size="xs" /> : null}
          {company ? <span>{company}</span> : null}
          {task.overdue && task.dueAt ? (
            <span className="font-medium text-tone-danger">
              Overdue · {countdown(new Date(task.dueAt))}
            </span>
          ) : null}
        </p>
      </div>
      {/* Icon and label always; on the dashboard the label is for screen readers and the tooltip. */}
      <StatusBadge
        status={TASK_PRIORITY_LABELS[task.priority]}
        compact={compact}
        className="shrink-0"
      />
    </li>
  );
}
