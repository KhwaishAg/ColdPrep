'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { NEEDS_DECISION, REPLY_STATUS, type ApplicationEmailRow } from './types';

/**
 * An application's emails in the order they happened (FR-035): what ColdPrep sent, and the
 * replies. Each reply links to its conversation in the inbox, where it can be confirmed.
 */
export function ApplicationEmails({
  applicationId,
}: {
  applicationId: string;
}): React.ReactElement {
  const emails = useApiResource<ApplicationEmailRow[]>(
    `/inbox/applications/${applicationId}/emails`,
  );
  return (
    <Section
      title="Emails"
      iconName="Mail"
      meta={emails.data ? String(emails.data.length) : undefined}
      description="Oldest first. Replies appear after ColdPrep has checked your inbox."
    >
      <DataState
        status={emails.status}
        data={emails.data}
        loading={<SkeletonRows rows={3} />}
        empty={{
          iconName: 'Mail',
          title: 'No emails on this application yet.',
          description:
            'Emails you send from ColdPrep, and the replies to them, are listed here in order.',
          action: { label: 'Open the inbox', href: '/inbox' },
        }}
        error={{ message: emails.error?.message, onRetry: emails.reload }}
      >
        {(rows) =>
          rows.map((m) => {
            const mine = m.direction === 'OUTBOUND';
            const open = m.suggestion?.status === 'PENDING';
            return (
              <SectionRow key={m.id} className="items-start">
                {mine ? (
                  <ArrowUpRight
                    className="mt-0.5 size-4 shrink-0 text-text-muted"
                    aria-label="Sent"
                  />
                ) : (
                  <ArrowDownLeft
                    className="mt-0.5 size-4 shrink-0 text-text-muted"
                    aria-label="Received"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-text">
                    {m.subject || 'No subject'}
                  </p>
                  <p className="truncate text-xs text-text-secondary">
                    {mine ? `To ${m.toEmails.join(', ')}` : `From ${m.fromName ?? m.fromEmail}`}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-muted">
                    {m.bodyText?.trim().replace(/\s+/g, ' ') || 'No text in this message.'}
                  </p>
                  {!mine ? (
                    <Link
                      href={`/inbox/${m.id}`}
                      className="mt-1 inline-block text-xs text-link underline underline-offset-2"
                    >
                      Open the conversation
                    </Link>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {m.suggestion && m.suggestion.classification !== 'OTHER' ? (
                    <StatusBadge
                      status={
                        open && m.suggestion.ambiguous
                          ? NEEDS_DECISION
                          : REPLY_STATUS[m.suggestion.classification]
                      }
                    />
                  ) : null}
                  <span className="tabular text-[11px] text-text-muted">
                    {formatDateTime(new Date(m.sentAt))}
                  </span>
                </div>
              </SectionRow>
            );
          })
        }
      </DataState>
    </Section>
  );
}
