'use client';

import * as React from 'react';
import Link from 'next/link';
import { reasonText } from '@coldprep/shared';
import { formatDate } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { StatusBadge } from '@/components/shared/status-badge';
import type { OutreachDetail } from '@/components/outreach/types';
import { FollowUpActions } from './follow-up-actions';

const WAITING = { label: 'Scheduled', icon: 'CalendarClock', tone: 'info' } as const;
const SENT = { label: 'Sent', icon: 'CheckCircle2', tone: 'success' } as const;
const CANCELLED = { label: 'Cancelled', icon: 'Minus', tone: 'neutral' } as const;

/**
 * Follow-ups in the composer (FR-028). On an email that was sent it lists the follow-ups
 * after it and what can be done with each; on a follow-up it says which email it follows, when
 * it was due, and, if it was cancelled, why it can no longer be sent.
 */
export function FollowUpPanel({
  detail: d,
  reload,
}: {
  detail: OutreachDetail;
  reload: () => void;
}): React.ReactElement | null {
  if (d.followUpOf) {
    const link = d.asFollowUp;
    return (
      <Section title="Follow-up" iconName="CalendarClock">
        <div className="flex flex-col gap-1.5 px-4 py-3.5 text-xs leading-relaxed text-text-secondary">
          <p>
            Follow-up {link?.sequenceNumber ?? 1} to{' '}
            <Link
              href={`/off-campus/outreach/${d.followUpOf.id}`}
              className="text-link underline underline-offset-2"
            >
              {d.followUpOf.subject ? `“${d.followUpOf.subject}”` : 'your earlier email'}
            </Link>
            . It goes in the same conversation, and only when you confirm it.
          </p>
          {link && link.status === 'CANCELLED' ? (
            <p role="alert" className="text-text">
              This follow-up was cancelled. {reasonText(link.cancelReason)} It cannot be sent.
            </p>
          ) : link && link.status === 'SCHEDULED' ? (
            <p>Due {formatDate(new Date(link.scheduledAt))}.</p>
          ) : null}
        </div>
      </Section>
    );
  }

  const sent = d.status === 'SENT' || d.status === 'REPLIED';
  if (!sent && d.followUps.length === 0) return null;

  return (
    <Section
      title="Follow-ups"
      iconName="CalendarClock"
      meta={d.followUps.length > 0 ? String(d.followUps.length) : undefined}
    >
      {d.followUps.length === 0 ? (
        <p className="px-4 py-3.5 text-xs leading-relaxed text-text-secondary">
          No follow-up is scheduled. ColdPrep schedules one when you send an email, unless they have
          replied or follow-ups are off in{' '}
          <Link
            href="/settings?section=follow-ups"
            className="text-link underline underline-offset-2"
          >
            Settings
          </Link>
          .
        </p>
      ) : (
        d.followUps.map((f) => (
          <SectionRow key={f.id} className="items-start">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <p className="text-[13px] text-text">
                Follow-up {f.sequenceNumber}
                <span className="text-text-secondary">
                  {f.status === 'SCHEDULED'
                    ? ` · due ${formatDate(new Date(f.scheduledAt))}`
                    : f.status === 'CANCELLED'
                      ? ` · ${reasonText(f.cancelReason)}`
                      : ''}
                </span>
              </p>
              {f.status === 'SCHEDULED' ? (
                <FollowUpActions
                  id={f.id}
                  draftOutreachId={f.followUpOutreachId ?? null}
                  scheduledAt={f.scheduledAt}
                  onChanged={reload}
                />
              ) : null}
            </div>
            <StatusBadge
              status={f.status === 'SCHEDULED' ? WAITING : f.status === 'SENT' ? SENT : CANCELLED}
            />
          </SectionRow>
        ))
      )}
    </Section>
  );
}
