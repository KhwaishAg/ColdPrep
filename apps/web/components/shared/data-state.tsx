'use client';

import * as React from 'react';
import { CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { EmptyState, type EmptyStateProps } from './empty-state';

/**
 * UI 48: every page handles loading, empty, populated, error and offline.
 *
 * Making it a component rather than a convention is the point. A page passes
 * its query state and its empty copy, and the five branches are then handled
 * the same way everywhere — there is no "happy path only" screen to come back
 * and fix later.
 *
 * Offline is checked before error, because a failed request while the browser
 * is offline is a connection problem, and telling the student their data
 * failed to load would be wrong and alarming.
 */

export type DataStatus = 'loading' | 'error' | 'success';

export interface DataStateProps<T> {
  status: DataStatus;
  /** Treated as empty when undefined, null, or an empty array. */
  data: T | null | undefined;
  /** Shape-matched skeleton for this screen (UI 37). */
  loading: React.ReactNode;
  /** UI 36: what is empty, why it matters, and the action that fixes it. */
  empty: EmptyStateProps;
  error?: { message?: string; onRetry?: () => void };
  children: (data: NonNullable<T>) => React.ReactNode;
}

export function DataState<T>({
  status,
  data,
  loading,
  empty,
  error,
  children,
}: DataStateProps<T>): React.ReactElement {
  const online = useOnline();

  if (!online && status !== 'success') {
    return <OfflineState />;
  }

  if (status === 'loading') {
    return <>{loading}</>;
  }

  if (status === 'error') {
    return <ErrorState message={error?.message} onRetry={error?.onRetry} />;
  }

  const isEmpty = data === null || data === undefined || (Array.isArray(data) && data.length === 0);
  if (isEmpty) {
    return <EmptyState {...empty} />;
  }

  return <>{children(data as NonNullable<T>)}</>;
}

/**
 * UI 48 offline. Distinct from an error on purpose: nothing is wrong with the
 * data, and the student does not need to do anything except reconnect.
 */
export function OfflineState({ className }: { className?: string }): React.ReactElement {
  return (
    <div
      className={cn('flex flex-col items-center justify-center gap-2.5 px-6 py-12', className)}
      role="status"
    >
      <div className="flex size-9 items-center justify-center rounded-[10px] bg-surface-2 text-text-muted">
        <CloudOff className="size-4" aria-hidden />
      </div>
      <div className="flex max-w-sm flex-col gap-1 text-center">
        <p className="text-[13px] font-semibold text-text">You are offline.</p>
        <p className="text-xs leading-relaxed text-text-secondary">
          Nothing is lost. This will fill in as soon as you are back on a connection.
        </p>
      </div>
    </div>
  );
}

/**
 * UI 48 error. The message is a sentence and the retry is right there — UI 40
 * rules out error text that only describes the failure.
 */
export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message?: string;
  onRetry?: () => void;
  className?: string;
}): React.ReactElement {
  return (
    <div
      className={cn('flex flex-col items-center justify-center gap-2.5 px-6 py-12', className)}
      role="alert"
    >
      <div className="flex size-9 items-center justify-center rounded-[10px] bg-tone-danger-surface text-tone-danger">
        <TriangleAlert className="size-4" aria-hidden />
      </div>
      <div className="flex max-w-sm flex-col gap-1 text-center">
        <p className="text-[13px] font-semibold text-text">That did not load.</p>
        <p className="text-xs leading-relaxed text-text-secondary">
          {message ?? 'Something went wrong on our side. Your data is fine.'}
        </p>
      </div>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry} className="mt-1">
          <RefreshCw className="size-3.5" aria-hidden />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Tracks connectivity for the offline branch.
 *
 * Starts optimistic: `navigator.onLine` is unavailable during the server render
 * and assuming offline would flash the offline state on every first paint.
 */
export function useOnline(): boolean {
  const [online, setOnline] = React.useState(true);

  React.useEffect(() => {
    const update = (): void => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return online;
}
