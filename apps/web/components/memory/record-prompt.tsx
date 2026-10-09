'use client';

import * as React from 'react';
import { ClipboardPen } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Section, SectionRow } from '@/components/layout/section';
import { toast } from '@/components/shared/toaster';
import { RoundDialog } from './round-dialog';
import type { DueRound, RoundDialogTarget } from './types';

/**
 * "How did it go?" for each assessment or interview that has passed with nothing recorded. The
 * student can record it, with the kind, time and application already filled in from the event, or
 * say it did not happen, which stops it being asked again. It is a prompt, never a nag: it only
 * looks back two weeks and it asks once per event.
 */
export function RecordPromptList({
  due,
  onChanged,
}: {
  due: DueRound[];
  onChanged: () => void;
}): React.ReactElement | null {
  const [target, setTarget] = React.useState<RoundDialogTarget | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  if (due.length === 0) return null;

  async function skip(d: DueRound): Promise<void> {
    setBusy(d.eventId);
    try {
      await apiSend('POST', '/memory/rounds', {
        applicationId: d.application.id,
        type: d.type,
        occurredAt: d.startsAt,
        outcome: 'SKIPPED',
        calendarEventId: d.eventId,
      });
      toast.message('Noted. It will not be asked again.');
      window.dispatchEvent(new Event('coldprep:changed'));
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not save that. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Section title="How did it go?" iconName="ClipboardList" meta={String(due.length)}>
        {due.map((d) => (
          <SectionRow key={d.eventId} className="flex-wrap gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-52">
              <p className="truncate text-[13px] font-semibold text-text">{d.title}</p>
              <p className="text-xs text-text-secondary">
                {d.application.title} · {formatDateTime(new Date(d.startsAt))}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                size="sm"
                variant="primary"
                aria-label={`Record ${d.title}`}
                onClick={() =>
                  setTarget({
                    applicationId: d.application.id,
                    type: d.type,
                    occurredAt: d.startsAt,
                    calendarEventId: d.eventId,
                  })
                }
              >
                <ClipboardPen className="size-3.5" aria-hidden />
                Record it
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy === d.eventId}
                aria-label={`${d.title} did not happen`}
                onClick={() => void skip(d)}
              >
                It did not happen
              </Button>
            </div>
          </SectionRow>
        ))}
      </Section>
      <RoundDialog
        target={target}
        onOpenChange={(o) => !o && setTarget(null)}
        onSaved={onChanged}
      />
    </>
  );
}

/** The same prompt for the dashboard: nothing at all when there is nothing to record. */
export function DashboardRecordPrompt(): React.ReactElement | null {
  const due = useApiResource<DueRound[]>('/memory/due');
  if (due.status !== 'success' || !due.data || due.data.length === 0) return null;
  return <RecordPromptList due={due.data} onChanged={due.reload} />;
}
