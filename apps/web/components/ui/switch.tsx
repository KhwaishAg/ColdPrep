'use client';

import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

/**
 * An on/off setting. Radix supplies the role, keyboard handling and state, and
 * the visible label is a real `<label>` next to it, so the control is named for
 * screen readers (UI §46). Never the only signal of state: callers put the
 * current meaning in the label's words.
 */
export function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>): React.ReactElement {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'transition-ui relative h-5 w-9 shrink-0 cursor-pointer rounded-full border border-border bg-surface-2',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'transition-ui block size-3.5 translate-x-[3px] rounded-full bg-surface shadow-card',
          'data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-primary-foreground',
        )}
      />
    </SwitchPrimitive.Root>
  );
}
