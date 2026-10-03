'use client';

import { useSyncExternalStore } from 'react';

/**
 * Reading a browser-only value without a hydration mismatch.
 *
 * The obvious shape — `useState(false)` plus an effect that sets it true — is
 * a cascading render, and React's lint rules reject it. `useSyncExternalStore`
 * is the supported way: it takes a separate server snapshot, so the server
 * renders the fallback and the client renders the real value on the first
 * commit with no intermediate state.
 */

/** Nothing to subscribe to: these values do not change after hydration. */
const noSubscribe = (): (() => void) => () => {};

/** True once the client has hydrated, false during the server render. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/**
 * UI 8 shows the search shortcut as `⌘ K` on Apple hardware and `Ctrl K`
 * elsewhere. The platform cannot be known on the server, so `Ctrl K` is the
 * server snapshot and the Apple form appears on hydration.
 */
export function useShortcutLabel(): string {
  return useSyncExternalStore(
    noSubscribe,
    () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K'),
    () => 'Ctrl K',
  );
}

/**
 * Greeting and date for the dashboard header (UI §9). Both depend on the
 * visitor's clock and time zone, which the server cannot know, so the server
 * snapshot is a neutral greeting and the real one appears on hydration instead
 * of causing a mismatch.
 */
export function useGreeting(): { greeting: string; today: string } {
  const greeting = useSyncExternalStore(
    noSubscribe,
    () => {
      const hour = new Date().getHours();
      return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    },
    () => 'Hello',
  );
  const today = useSyncExternalStore(
    noSubscribe,
    () =>
      new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }).format(
        new Date(),
      ),
    () => '',
  );
  return { greeting, today };
}
