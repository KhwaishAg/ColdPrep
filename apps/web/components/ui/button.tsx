'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * UI 31. Primary is a solid action — blue in light mode, violet in dark, both
 * from the token so the component has no colour of its own. Secondary is a
 * bordered surface. Danger exists but is rare by design.
 *
 * Heights match the input scale (40–44px for `md`) so a button beside a field
 * lines up without a wrapper doing the work.
 */
const buttonVariants = cva(
  cn(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-control',
    'font-semibold whitespace-nowrap transition-ui select-none',
    'focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2',
    'disabled:pointer-events-none disabled:opacity-50',
    "[&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
  ),
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover shadow-card',
        secondary: 'bg-surface text-text border-border border hover:bg-surface-2',
        ghost: 'text-text-secondary hover:bg-surface-2 hover:text-text',
        danger: 'bg-[#b91c1c] text-white hover:brightness-95 dark:bg-danger dark:text-[#0b0a13]',
        link: 'text-primary h-auto p-0 underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 px-2.5 text-xs',
        md: 'h-10 px-3.5 text-sm',
        lg: 'h-11 px-5 text-sm',
        icon: 'size-8 p-0',
        iconMd: 'size-10 p-0',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps
  extends React.ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Render as the child element instead of a `button` — for links. */
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps): React.ReactElement {
  const Component = asChild ? Slot : 'button';
  return (
    <Component
      data-slot="button"
      // A button is not a submit button unless it says so: inside a form, the default
      // would quietly turn any action button into one (Enter in a field would run it).
      {...(asChild ? {} : { type: 'button' as const })}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { buttonVariants };
