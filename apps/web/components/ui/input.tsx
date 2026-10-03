import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * UI 31: 40–44px high, subtle border, clear focus ring. 44px is the default
 * because that is also the comfortable touch target on mobile (UI 34).
 */
export function Input({
  className,
  type = 'text',
  ...props
}: React.ComponentProps<'input'>): React.ReactElement {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text',
        'transition-ui placeholder:text-text-muted',
        'focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60',
        'aria-invalid:border-danger aria-invalid:outline-danger',
        // Lets a leading icon sit inside the field without a wrapper component.
        'data-[has-icon=true]:pl-9',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>): React.ReactElement {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-24 w-full rounded-control border border-border bg-surface px-3 py-2.5 text-sm text-text',
        'transition-ui resize-y leading-relaxed placeholder:text-text-muted',
        'focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60',
        'aria-invalid:border-danger',
        className,
      )}
      {...props}
    />
  );
}
