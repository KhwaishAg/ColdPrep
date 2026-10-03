import * as React from 'react';
import { cn } from '@/lib/utils';
import { Icon } from './icon';
import { Button } from '@/components/ui/button';

/**
 * UI 36: "Every empty state should be useful."
 *
 * The spec's example is three parts, and this component requires all three:
 * what is empty, why it matters, and the one action that fixes it. "No
 * applications." on its own is what it exists to prevent.
 *
 *   No applications yet.
 *   Your placement pipeline starts here.
 *   [Add your first application]
 *
 * The icon is small and muted on purpose — UI 2 rules out giant colourful
 * icons and unnecessary illustrations.
 */
export interface EmptyStateProps {
  /** Lucide icon name (UI 32). */
  iconName: string;
  /** What is empty. A full sentence. */
  title: string;
  /** Why it matters, or what to do. One or two short lines (UI 40). */
  description: string;
  action?: {
    label: string;
    onClick?: () => void;
    href?: string;
  };
  /** A quieter alternative beside the main action. */
  secondaryAction?: {
    label: string;
    onClick?: () => void;
    href?: string;
  };
  /** `inline` sits inside a section; `page` fills an empty screen. */
  size?: 'inline' | 'page';
  className?: string;
}

export function EmptyState({
  iconName,
  title,
  description,
  action,
  secondaryAction,
  size = 'inline',
  className,
}: EmptyStateProps): React.ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'page' ? 'gap-3 px-6 py-20' : 'gap-2.5 px-6 py-12',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-[10px] bg-surface-2 text-text-muted',
          size === 'page' ? 'size-11' : 'size-9',
        )}
      >
        <Icon name={iconName} className={size === 'page' ? 'size-5' : 'size-4'} />
      </div>

      <div className="flex max-w-sm flex-col gap-1">
        <p className={cn('font-semibold text-text', size === 'page' ? 'text-sm' : 'text-[13px]')}>
          {title}
        </p>
        <p className="text-xs leading-relaxed text-text-secondary">{description}</p>
      </div>

      {action || secondaryAction ? (
        <div className="mt-1 flex items-center gap-2">
          {action ? <EmptyAction {...action} variant="primary" /> : null}
          {secondaryAction ? <EmptyAction {...secondaryAction} variant="secondary" /> : null}
        </div>
      ) : null}
    </div>
  );
}

function EmptyAction({
  label,
  onClick,
  href,
  variant,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  variant: 'primary' | 'secondary';
}): React.ReactElement {
  if (href) {
    return (
      <Button asChild size="sm" variant={variant}>
        <a href={href}>{label}</a>
      </Button>
    );
  }
  return (
    <Button size="sm" variant={variant} onClick={onClick}>
      {label}
    </Button>
  );
}
