'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CircleAlert } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';

/** A date for an `<input type="date">`, in the student's own time zone. */
export function dateInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * What can be done with a follow-up that is waiting: read it (writing it first if it is not
 * written yet), move it to another day, or drop it. Nothing here sends anything; reading a
 * follow-up opens its draft, which is sent like any other email, after a confirmation.
 */
export function FollowUpActions({
  id,
  draftOutreachId,
  scheduledAt,
  onChanged,
}: {
  id: string;
  draftOutreachId: string | null;
  scheduledAt: string;
  onChanged: () => void;
}): React.ReactElement {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [moving, setMoving] = React.useState(false);
  const [day, setDay] = React.useState(dateInputValue(scheduledAt));
  const [error, setError] = React.useState<string | null>(null);

  async function attempt(work: () => Promise<void>, fallback: string): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const review = (): Promise<void> =>
    attempt(async () => {
      if (draftOutreachId) {
        router.push(`/off-campus/outreach/${draftOutreachId}`);
        return;
      }
      const { outreachId } = await apiSend<{ outreachId: string }>(
        'POST',
        `/follow-ups/${id}/prepare`,
      );
      router.push(`/off-campus/outreach/${outreachId}`);
    }, 'ColdPrep could not write that follow-up. Try again.');

  const cancel = (): Promise<void> =>
    attempt(async () => {
      await apiSend('POST', `/follow-ups/${id}/cancel`);
      toast.message('Follow-up cancelled. Nothing was sent.');
      onChanged();
    }, 'Could not cancel that. Try again.');

  const move = (): Promise<void> =>
    attempt(async () => {
      await apiSend('PATCH', `/follow-ups/${id}`, {
        scheduledAt: new Date(`${day}T09:00:00`).toISOString(),
      });
      toast.success('Follow-up moved');
      setMoving(false);
      onChanged();
    }, 'Could not move that. Try again.');

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={() => void review()}>
          {draftOutreachId ? 'Review and send' : 'Write it now'}
        </Button>
        {moving ? null : (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setMoving(true)}>
            Change date
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel()}>
          Cancel follow-up
        </Button>
      </div>
      {moving ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`follow-up-day-${id}`} className="text-xs font-medium text-text">
            New date
          </label>
          <Input
            id={`follow-up-day-${id}`}
            type="date"
            className="h-9 w-44"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
          <Button size="sm" variant="primary" disabled={busy || !day} onClick={() => void move()}>
            Save date
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMoving(false)}>
            Keep it
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-tone-danger">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}
