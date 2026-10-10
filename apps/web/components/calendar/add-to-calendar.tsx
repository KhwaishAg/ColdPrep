'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarPlus } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { Button, type ButtonProps } from '@/components/ui/button';
import { toast } from '@/components/shared/toaster';

/** Tells every open resource to reload, so statuses follow the push. */
const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

/**
 * "Add to calendar" (FR-044): pushes one event, or every upcoming event of an
 * application, to the connected Google or Outlook calendar.
 *
 * The push runs in the background, so the answer is "queued"; the status on each
 * event says how it went. The list is refreshed a couple of times shortly after,
 * which is about as long as the provider takes, rather than leaving the badge
 * saying "adding" until the next visit.
 *
 * With no calendar connected it says so and points at Settings, instead of doing
 * nothing.
 */
export function AddToCalendarButton({
  target,
  label = 'Add to calendar',
  variant = 'secondary',
  size,
  onNeedsConnection,
}: {
  target: { eventId: string } | { applicationId: string };
  label?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  /** Called when there is no calendar connected, so a screen can offer its own prompt. */
  onNeedsConnection?: () => void;
}): React.ReactElement {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function push(): Promise<void> {
    setPending(true);
    try {
      const result = await apiSend<{ queued: number; total: number; provider: string }>(
        'POST',
        '/calendar/sync',
        target,
      );
      if (result.total === 0) {
        toast.message('Nothing upcoming to add.', {
          description: 'Events that have already happened are not added.',
        });
      } else {
        toast.success(
          result.total === 1
            ? 'Adding it to your calendar'
            : `Adding ${result.total} events to your calendar`,
        );
        announceChange();
        window.setTimeout(announceChange, 2500);
        window.setTimeout(announceChange, 7000);
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 412) {
        onNeedsConnection?.();
        toast.error('No calendar is connected yet.', {
          description: 'Connect Google or Outlook in Settings, then try again.',
          action: {
            label: 'Open Settings',
            onClick: () => router.push('/settings?section=calendar'),
          },
        });
      } else {
        toast.error(
          error instanceof ApiRequestError ? error.message : 'Could not add that. Try again.',
        );
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={pending}
      onClick={() => void push()}
    >
      <CalendarPlus className="size-4" aria-hidden />
      {pending ? 'Adding...' : label}
    </Button>
  );
}

/** A link to the Calendar settings, for places that explain why nothing is connected. */
export function ConnectCalendarLink({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Link href="/settings?section=calendar" className="text-link underline underline-offset-2">
      {children}
    </Link>
  );
}
