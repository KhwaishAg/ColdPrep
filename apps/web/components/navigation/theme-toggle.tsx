'use client';

import * as React from 'react';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHydrated } from '@/lib/client-only';

/**
 * Light / dark switch (UI 3, UI 4).
 *
 * The icon waits for hydration: `next-themes` cannot know the resolved theme
 * during the server render, so drawing a sun or a moon early would guess wrong
 * half the time and flip on hydration.
 *
 * The accessible name does not wait, and deliberately does not name the target
 * state. A label that changes on hydration is a label a screen reader can
 * announce from the wrong render — so it stays "Switch theme" throughout, and
 * the tooltip carries the detail once the theme is actually known.
 */
export function ThemeToggle({ className }: { className?: string }): React.ReactElement {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useHydrated();

  const isDark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label="Switch theme"
      title={mounted ? (isDark ? 'Switch to light mode' : 'Switch to dark mode') : undefined}
      className={cn(
        'transition-ui text-text-muted hover:bg-surface-hover hover:text-text',
        'flex size-7 shrink-0 items-center justify-center rounded-control',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
        className,
      )}
    >
      {mounted ? (
        isDark ? (
          <Moon className="size-3.5" aria-hidden />
        ) : (
          <Sun className="size-3.5" aria-hidden />
        )
      ) : (
        <span aria-hidden className="size-3.5" />
      )}
    </button>
  );
}
