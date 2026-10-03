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
