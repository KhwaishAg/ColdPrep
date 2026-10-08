'use client';

import * as React from 'react';
import Link from 'next/link';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { FollowUpActions } from './follow-up-actions';
import type { FollowUpList as List, FollowUpRow } from './types';

const OVERDUE = {
  label: 'Overdue',
  icon: 'AlarmClock',
  tone: 'warning',
  hint: 'It was due before today.',
} as const;
const SCHEDULED = { label: 'Scheduled', icon: 'CalendarClock', tone: 'info' } as const;
const SENT = { label: 'Sent', icon: 'CheckCircle2', tone: 'success' } as const;
const CANCELLED = { label: 'Cancelled', icon: 'Minus', tone: 'neutral' } as const;

/**
 * The Follow-ups tab of the Placement Inbox (FR-028, FR-043). What is overdue comes first,
 * then what is coming. A follow-up is a reminder with a draft: nothing here sends, and
 * "Review and send" opens the draft, which is sent only when it is confirmed.
 */
export function FollowUpList(): React.ReactElement {
  const list = useApiResource<List>('/follow-ups');
  return (
    <>
      <Section
        title="Waiting"
        iconName="CalendarClock"
        meta={list.data ? String(list.data.waiting.length) : undefined}
        description="Each is a short draft for you to read. ColdPrep never sends one for you, and cancels it if they reply."
      >
        <DataState
          status={list.status}
          data={list.data && list.data.waiting.length > 0 ? list.data.waiting : null}
          loading={<SkeletonRows rows={3} />}
          empty={{
            iconName: 'CalendarClock',
            title: 'No follow-ups waiting.',
            description:
              'When you send an email, ColdPrep schedules a follow-up a few days on. If they have not replied by then, it writes a short draft and tells you.',
          }}
          error={{ message: list.error?.message, onRetry: list.reload }}
        >
          {(rows) => rows.map((f) => <Row key={f.id} f={f} onChanged={list.reload} />)}
        </DataState>
      </Section>

      {list.data && list.data.recent.length > 0 ? (
        <Section title="Earlier" iconName="Clock" className="mt-4">
          {list.data.recent.map((f) => (
            <Row key={f.id} f={f} onChanged={list.reload} />
          ))}
        </Section>
      ) : null}
    </>
  );
}

function Row({ f, onChanged }: { f: FollowUpRow; onChanged: () => void }): React.ReactElement {
  const waiting = f.status === 'SCHEDULED';
  const who = f.contact?.name ?? `the ${f.company?.name ?? ''} team`;
  const badge = waiting
    ? f.overdue
      ? OVERDUE
      : SCHEDULED
    : f.status === 'SENT'
      ? SENT
      : CANCELLED;
  return (
    <SectionRow className="items-start">
      <CompanyAvatar name={f.company?.name ?? '?'} logoUrl={null} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div>
          <p className="truncate text-[13px] font-medium text-text">
            Follow up with {who}
            {f.company ? (
              <span className="font-normal text-text-secondary"> · {f.company.name}</span>
            ) : null}
          </p>
          <p className="truncate text-xs text-text-secondary">
            Follow-up {f.sequenceNumber}
            {f.role ? ` · ${f.role}` : ''}
            {f.original.subject ? ` · about “${f.original.subject}”` : ''}
          </p>
          {f.reason ? <p className="text-xs text-text-muted">{f.reason}</p> : null}
          {f.applicationId ? (
            <Link
              href={`/applications/${f.applicationId}`}
              className="text-[11px] text-text-muted hover:underline"
            >
              Open the application
            </Link>
          ) : null}
        </div>
        {waiting ? (
          <FollowUpActions
            id={f.id}
            draftOutreachId={f.draftOutreachId}
            scheduledAt={f.scheduledAt}
            onChanged={onChanged}
          />
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <StatusBadge status={badge} />
        <span className="tabular text-[11px] text-text-muted">
          {waiting
            ? `Due ${formatDate(new Date(f.scheduledAt))}`
            : f.sentAt
              ? `Sent ${formatDate(new Date(f.sentAt))}`
              : ''}
        </span>
      </div>
    </SectionRow>
  );
}
