'use client';

import * as React from 'react';
import { useTheme } from 'next-themes';
import { Toaster as Sonner, toast } from 'sonner';

/**
 * UI 38: subtle bottom-right notifications. "Application added", not a modal.
 *
 * The styling comes from the design tokens rather than Sonner's defaults, so a
 * toast matches the surface it appears over in both themes. Four seconds is
 * long enough to read a short confirmation and short enough not to sit there.
 */
export function Toaster(): React.ReactElement {
  const { resolvedTheme } = useTheme();

  return (
    <Sonner
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      position="bottom-right"
      duration={4000}
      gap={8}
      toastOptions={{
        classNames: {
          toast:
            'bg-surface-overlay border-border text-text rounded-card border shadow-overlay text-[13px] gap-2.5',
          title: 'font-medium',
          description: 'text-text-secondary text-xs',
          actionButton: 'bg-primary text-primary-foreground rounded-chip text-xs font-semibold',
          cancelButton: 'text-text-secondary text-xs',
          icon: 'size-4',
          success: 'text-tone-success',
          error: 'text-tone-danger',
          warning: 'text-tone-warning',
        },
      }}
    />
  );
}

export { toast };
