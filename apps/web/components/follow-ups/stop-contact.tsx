'use client';

import * as React from 'react';
import Link from 'next/link';
import { CircleAlert } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/shared/toaster';

/**
 * Stop contacting someone (SRS 7). Once set, nothing is sent to them again, by hand or as a
 * follow-up, and the follow-ups waiting for them are cancelled. It is asked about first,
 * because it is easy to undo but the student should know what it does.
 */
export function StopContact({
  contactId,
  email,
  name,
  stopped,
  onChanged,
}: {
  contactId?: string;
  email?: string;
  name: string;
  stopped: boolean;
  onChanged: () => void;
}): React.ReactElement {
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (stopped) {
    return (
      <p className="text-xs leading-relaxed text-text-secondary">
        You asked ColdPrep to stop contacting {name}. Nothing is sent to them.{' '}
        <Link
          href="/settings?section=follow-ups"
          className="text-link underline underline-offset-2"
        >
          Allow it again in Settings
        </Link>
        .
      </p>
    );
  }

  async function stop(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const res = await apiSend<{ cancelledFollowUps: number }>('POST', '/stop-contacts', {
        ...(contactId ? { contactId } : {}),
        ...(email ? { email } : {}),
      });
      toast.success(
        res.cancelledFollowUps > 0
          ? `Stopped. ${res.cancelledFollowUps} follow-up${res.cancelledFollowUps === 1 ? ' was' : 's were'} cancelled.`
          : 'Stopped. Nothing more will be sent to them.',
      );
      setAsking(false);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return asking ? (
    <div className="flex flex-col gap-2 rounded-control bg-surface-2 p-3">
      <p className="text-xs leading-relaxed text-text-secondary">
        ColdPrep will not send anything to {name} again, and will cancel the follow-ups waiting for
        them. You can allow it again in Settings.
      </p>
      {error ? (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-tone-danger">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button size="sm" variant="danger" disabled={busy} onClick={() => void stop()}>
          Stop contacting
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </div>
  ) : (
    <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
      Stop contacting {name}
    </Button>
  );
}
