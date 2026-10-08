'use client';

import * as React from 'react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { MAX_FOLLOW_UP_DELAY_DAYS, MIN_FOLLOW_UP_DELAY_DAYS } from '@coldprep/shared';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { toast } from '@/components/shared/toaster';
import type { FollowUpSettings, StopRow } from '@/components/follow-ups/types';

/**
 * Settings → Follow-ups (FR-028, SRS 7, SRS 8.1): whether a follow-up is scheduled when an
 * email goes out, how many days after, and the people ColdPrep has been told to leave alone.
 * Follow-ups are never sent for the student: this only decides when a draft is written.
 */
export function FollowUpsSection(): React.ReactElement {
  const settings = useApiResource<FollowUpSettings>('/follow-ups/settings');
  const stops = useApiResource<StopRow[]>('/stop-contacts');
  return (
    <Section
      id="follow-ups"
      title="Follow-ups"
      iconName="CalendarClock"
      description="When to remind you to follow up, and who ColdPrep must leave alone."
    >
      <DataState
        status={settings.status}
        data={settings.data}
        loading={<SkeletonRows rows={2} withAvatar={false} />}
        empty={{
          iconName: 'CalendarClock',
          title: 'No settings.',
          description: 'Nothing to show.',
        }}
        error={{ message: settings.error?.message, onRetry: settings.reload }}
      >
        {(s) => <Form key={`${s.enabled}-${s.delayDays}`} initial={s} reload={settings.reload} />}
      </DataState>

      <div className="border-t border-border-subtle">
        <p className="px-4 pt-3 pb-1 text-[13px] font-medium text-text">Not to be contacted</p>
        <DataState
          status={stops.status}
          data={stops.data}
          loading={<SkeletonRows rows={1} withAvatar={false} />}
          empty={{
            iconName: 'CheckCircle2',
            title: 'No one is on the list.',
            description:
              'If someone asks you to stop, use “Stop contacting” on their email or in the inbox. Nothing is sent to them again, and their follow-ups are cancelled.',
            size: 'inline',
          }}
          error={{ message: stops.error?.message, onRetry: stops.reload }}
        >
          {(rows) => rows.map((r) => <StopEntry key={r.id} row={r} onChanged={stops.reload} />)}
        </DataState>
      </div>
    </Section>
  );
}

function Form({
  initial,
  reload,
}: {
  initial: FollowUpSettings;
  reload: () => void;
}): React.ReactElement {
  const [enabled, setEnabled] = React.useState(initial.enabled);
  const [days, setDays] = React.useState(String(initial.delayDays));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const changed = enabled !== initial.enabled || Number(days) !== initial.delayDays;

  async function save(): Promise<void> {
    setError(null);
    const delayDays = Number(days);
    if (
      !Number.isInteger(delayDays) ||
      delayDays < MIN_FOLLOW_UP_DELAY_DAYS ||
      delayDays > MAX_FOLLOW_UP_DELAY_DAYS
    ) {
      setError(
        `Use a whole number of days, from ${MIN_FOLLOW_UP_DELAY_DAYS} to ${MAX_FOLLOW_UP_DELAY_DAYS}.`,
      );
      return;
    }
    setBusy(true);
    try {
      const res = await apiSend<{ cancelled: number }>('PUT', '/follow-ups/settings', {
        enabled,
        delayDays,
      });
      toast.success(
        !enabled && res.cancelled > 0
          ? `Follow-ups are off. ${res.cancelled} waiting ${res.cancelled === 1 ? 'was' : 'were'} cancelled.`
          : 'Follow-up settings saved',
      );
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionRow className="items-start gap-4">
        <div className="flex flex-1 flex-col gap-0.5">
          <label htmlFor="follow-ups-enabled" className="text-[13px] font-medium text-text">
            Schedule a follow-up when I send an email
          </label>
          <p className="text-xs leading-relaxed text-text-secondary">
            ColdPrep never sends a follow-up for you. When one is due it writes a short draft and
            tells you; you read it and confirm it like any other email. It is cancelled if they
            reply, and ColdPrep sends at most {initial.cap} to one person.
          </p>
        </div>
        <Switch
          id="follow-ups-enabled"
          checked={enabled}
          onCheckedChange={setEnabled}
          disabled={busy}
        />
      </SectionRow>
      <SectionRow className="flex-wrap items-center gap-3">
        <label htmlFor="follow-ups-days" className="text-[13px] font-medium text-text">
          Follow up after
        </label>
        <Input
          id="follow-ups-days"
          type="number"
          inputMode="numeric"
          min={MIN_FOLLOW_UP_DELAY_DAYS}
          max={MAX_FOLLOW_UP_DELAY_DAYS}
          className="h-9 w-20"
          value={days}
          disabled={!enabled || busy}
          onChange={(e) => setDays(e.target.value)}
        />
        <span className="text-[13px] text-text-secondary">days</span>
        <Button
          size="sm"
          variant="primary"
          className="ml-auto"
          disabled={busy || !changed}
          onClick={() => void save()}
        >
          Save
        </Button>
        {error ? (
          <p role="alert" className="basis-full text-xs text-tone-danger">
            {error}
          </p>
        ) : null}
      </SectionRow>
    </>
  );
}

function StopEntry({
  row,
  onChanged,
}: {
  row: StopRow;
  onChanged: () => void;
}): React.ReactElement {
  const [busy, setBusy] = React.useState(false);
  async function allow(): Promise<void> {
    setBusy(true);
    try {
      await apiSend('DELETE', `/stop-contacts/${row.id}`);
      toast.success('Allowed again');
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not change that.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <SectionRow>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-text">
          {row.contact?.name ?? row.email}
          {row.contact ? (
            <span className="text-text-secondary"> · {row.contact.company.name}</span>
          ) : null}
        </p>
        <p className="truncate text-xs text-text-muted">
          {row.email}
          {row.reason ? ` · ${row.reason}` : ''} · stopped {formatDate(new Date(row.createdAt))}
        </p>
      </div>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void allow()}>
        Allow again
      </Button>
    </SectionRow>
  );
}
