'use client';

import * as React from 'react';
import Link from 'next/link';
import { Section, SectionRow } from '@/components/layout/section';
import { Badge } from '@/components/ui/badge';
import { AiMark } from '@/components/ai/ai-mark';
import { DataState } from '@/components/shared/data-state';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { SkeletonRows } from '@/components/shared/skeleton';
import { useApiResource } from '@/lib/use-api-resource';
import { countdown } from '@/lib/format';
import type { OutreachRow } from './types';

const STATUS: Record<OutreachRow['status'], string> = {
  DRAFT: 'Draft',
  QUEUED: 'Sending',
  SENT: 'Sent',
  DELIVERY_FAILED: 'Not delivered',
  REPLIED: 'Replied',
  BOUNCED: 'Bounced',
  STOPPED: 'Stopped',
};

/** The Outreach tab on Off-Campus (UI §17): every email you have drafted. */
export function OutreachList(): React.ReactElement {
  const outreach = useApiResource<OutreachRow[]>('/outreach');
  return (
    <Section
      title="Outreach"
      iconName="Mail"
      meta={outreach.data ? String(outreach.data.length) : undefined}
      description="Emails you are writing. Each one is a draft until you approve it."
    >
      <DataState
        status={outreach.status}
        data={outreach.data}
        loading={<SkeletonRows rows={3} />}
        empty={{
          iconName: 'Mail',
          title: 'No emails yet.',
          description:
            'Open a company, then choose Draft an email on a role or a contact. ColdPrep writes a first draft from your profile and what it read about the company, and you edit it.',
          action: { label: 'Go to companies', href: '/companies' },
        }}
        error={{ message: outreach.error?.message, onRetry: outreach.reload }}
      >
        {(rows) =>
          rows.map((r) => (
            <SectionRow key={r.id} interactive>
              <CompanyAvatar
                name={r.company?.name ?? '?'}
                logoUrl={r.company?.logoUrl ?? null}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/off-campus/outreach/${r.id}`}
                  className="block truncate text-[13px] font-medium text-text hover:underline"
                >
                  {r.subject || 'No subject yet'}
                </Link>
                <p className="truncate text-xs text-text-secondary">
                  To {r.contact?.name ?? `the ${r.company?.name ?? ''} team`}
                  {r.company ? ` · ${r.company.name}` : ''}
                  {r.opportunity ? ` · ${r.opportunity.title}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <div className="flex items-center gap-1.5">
                  {r.draft?.isAiGenerated ? <AiMark label="AI draft" size="xs" /> : null}
                  {r.draft && !r.draft.isAiGenerated && r.draft.editedByUserAt ? (
                    <span className="text-[11px] text-text-muted">Edited</span>
                  ) : null}
                  <Badge appearance="outline">{STATUS[r.status]}</Badge>
                </div>
                <span className="tabular text-[11px] text-text-muted">
                  {countdown(new Date(r.updatedAt))}
                </span>
              </div>
            </SectionRow>
          ))
        }
      </DataState>
    </Section>
  );
}
