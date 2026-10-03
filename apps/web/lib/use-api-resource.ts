'use client';

import * as React from 'react';
import { ApiRequestError, apiFetch } from './api';
import type { DataStatus } from '@/components/shared/data-state';

/**
 * Loads something from the API and reports it in the shape `DataState` wants.
 *
 * Worth having in one place rather than per screen: UI §48 requires every page
 * to handle loading, empty, populated, error and offline, and a hand-rolled
 * `useEffect` per screen gets one of them subtly wrong every time.
 *
 * Two details that are easy to get wrong alone:
 *
 *   - Nothing is set synchronously inside the effect. The status starts as
 *     `loading`, so there is no state update before the first await — which is
 *     both what React's rules require and one less render.
 *   - A response that arrives after the component has moved on is dropped.
 *     Without that, a slow first request can overwrite a fast second one and
 *     the screen shows stale data with no sign anything is wrong.
 */
export interface ApiResource<T> {
  status: DataStatus;
  data: T | null;
  error: ApiRequestError | null;
  /** Re-runs the request. Safe to pass straight to a retry button. */
  reload: () => void;
}

export function useApiResource<T>(path: string | null): ApiResource<T> {
  const [state, setState] = React.useState<{
    status: DataStatus;
    data: T | null;
    error: ApiRequestError | null;
  }>({ status: path ? 'loading' : 'success', data: null, error: null });

  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!path) return;

    let active = true;

    void (async () => {
      try {
        const data = await apiFetch<T>(path);
        if (active) setState({ status: 'success', data, error: null });
      } catch (error) {
        if (!active) return;
        setState({
          status: 'error',
          data: null,
          error: error instanceof ApiRequestError ? error : null,
        });
      }
    })();

    return () => {
      active = false;
    };
  }, [path, attempt]);

  // Anything added through the shell (quick-add from the palette, say) announces
  // itself, so whatever screen is open refreshes rather than showing stale data.
  React.useEffect(() => {
    const onChanged = (): void => setAttempt((value) => value + 1);
    window.addEventListener('coldprep:changed', onChanged);
    return () => window.removeEventListener('coldprep:changed', onChanged);
  }, []);

  const reload = React.useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, reload };
}
