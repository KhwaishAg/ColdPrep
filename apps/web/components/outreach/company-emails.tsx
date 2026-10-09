'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Section, SectionRow } from '@/components/layout/section';
import { AiMark } from '@/components/ai/ai-mark';
import { SkeletonRows } from '@/components/shared/skeleton';
import { useApiResource } from '@/lib/use-api-resource';
import { countdown } from '@/lib/format';
import { draftDialogKey } from './draft-dialog';
import { loadForm } from './unsaved';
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

/**
 * The emails written to a company, on the company's own page, so a draft is found where it was
 * started and not only under Off-Campus. If an email was started and not yet written, because the
 * student left the dialog half-filled, that is said first, with a way back into it.
 */
export function CompanyEmails({
  companyId,
  dialogOpen,
  onContinue,
}: {
  companyId: string;
  /** Whether the dialog is open, so a note that was just kept is noticed when it closes. */
  dialogOpen: boolean;
  onContinue: () => void;
}): React.ReactElement {
  const outreach = useApiResource<OutreachRow[]>('/outreach');
  const rows = (outreach.data ?? []).filter((r) => r.company?.id === companyId);
  const halfWritten = React.useMemo(
    () => (dialogOpen ? null : loadForm<unknown>(draftDialogKey(companyId))),
    [companyId, dialogOpen],
  );

  return (
    <Section
      title="Emails"
      iconName="Mail"
      meta={rows.length > 0 ? String(rows.length) : undefined}
    >
      {halfWritten ? (
        <SectionRow className="flex-wrap gap-y-2 bg-tone-info-surface">
          <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-text">
            You started an email here and have not written it yet. What you typed is kept.
          </p>
          <Button size="sm" variant="primary" onClick={onContinue}>
            Continue it
          </Button>
        </SectionRow>
      ) : null}
      {outreach.status === 'loading' ? (
        <SkeletonRows rows={2} withAvatar={false} />
      ) : outreach.status === 'error' ? (
        <SectionRow>
          <p className="flex-1 text-xs text-text-secondary">That did not load.</p>
          <Button size="sm" variant="secondary" onClick={outreach.reload}>
            Try again
          </Button>
        </SectionRow>
      ) : rows.length === 0 ? (
        <SectionRow>
          <p className="text-xs leading-relaxed text-text-secondary">
            No emails to this company yet. Drafts you write, and emails you send, are listed here.
          </p>
        </SectionRow>
      ) : (
        rows.map((r) => (
          <SectionRow key={r.id} interactive>
            <div className="min-w-0 flex-1">
              <Link
                href={`/off-campus/outreach/${r.id}`}
                className="block truncate text-[13px] font-medium text-text hover:underline"
              >
                {r.subject || 'No subject yet'}
              </Link>
              <p className="truncate text-xs text-text-secondary">
                To {r.contact?.name ?? 'the team'}
                {r.opportunity ? ` · ${r.opportunity.title}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {r.draft?.isAiGenerated ? <AiMark label="AI draft" size="xs" /> : null}
              <Badge appearance="outline">{STATUS[r.status]}</Badge>
              <span className="tabular text-[11px] text-text-muted">
                {countdown(new Date(r.updatedAt))}
              </span>
            </div>
          </SectionRow>
        ))
      )}
    </Section>
  );
}
