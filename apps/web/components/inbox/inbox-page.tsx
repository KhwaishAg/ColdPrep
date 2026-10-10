'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CircleAlert, Loader2, RefreshCw } from 'lucide-react';
import type { JobResult } from '@coldprep/shared';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { DataState } from '@/components/shared/data-state';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { FollowUpList } from '@/components/follow-ups/follow-up-list';
import {
  NEEDS_DECISION,
  REPLY_STATUS,
  type InboxList,
  type InboxStatus,
  type ThreadRow,
} from './types';

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'replies', label: 'Replies' },
  { id: 'interviews', label: 'Interviews' },
  { id: 'followups', label: 'Follow-ups' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const EMPTY: Record<Exclude<TabId, 'followups'>, { title: string; description: string }> = {
  all: {
    title: 'No replies yet.',
    description:
      'When someone you have written to answers, it shows up here with a suggestion for what it means. Nothing changes until you confirm it.',
  },
  replies: {
    title: 'No replies from people yet.',
    description: 'Automatic replies and delivery failures are kept out of this tab.',
  },
  interviews: {
    title: 'No interview invitations yet.',
    description: 'A reply that invites you to a call, a test or an interview appears here.',
  },
};

/** Waits for a queued look at the inbox, and says how it went. */
async function waitFor(jobId: string): Promise<string> {
  for (let i = 0; i < 90; i += 1) {
    await new Promise((r) => setTimeout(r, 1000));
    const status = await apiFetch<JobResult>(`/jobs/${jobId}`);
    if (status.status === 'SUCCEEDED') return status.progressMessage ?? 'Your inbox is up to date.';
    if (status.status === 'FAILED') throw new Error(status.failureReason ?? 'That did not finish.');
  }
  throw new Error('That is taking longer than expected. It will keep going in the background.');
}

/**
 * The Placement Inbox (UI 22, FR-031 to FR-035): replies to the emails you sent and mail from
 * the companies you are tracking, each with what ColdPrep thinks it is. It is a way to read
 * and decide, not a mailbox: nothing is sent from here, and nothing changes until you confirm.
 */
export function InboxPage(): React.ReactElement {
  const status = useApiResource<InboxStatus>('/inbox/status');
  const wanted = useSearchParams().get('tab');
  const [tab, setTab] = React.useState<TabId>(
    TABS.some((t) => t.id === wanted) ? (wanted as TabId) : 'all',
  );
  const list = useApiResource<InboxList>(`/inbox?tab=${tab}`);
  const [checking, setChecking] = React.useState(false);

  async function checkNow(): Promise<void> {
    setChecking(true);
    try {
      const job = await apiSend<JobResult>('POST', '/inbox/sync');
      toast.success(await waitFor(job.jobId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not check your inbox.');
    } finally {
      setChecking(false);
      status.reload();
      list.reload();
    }
  }

  const s = status.data;
  return (
    <>
      <PageHeader
        title="Placement Inbox"
        subtitle={
          s?.pending
            ? `${s.pending} ${s.pending === 1 ? 'reply is' : 'replies are'} waiting for you to decide what it means.`
            : 'Replies to your emails, and what they look like. Nothing changes until you confirm it.'
        }
        actions={
          s?.canRead ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void checkNow()}
              disabled={checking}
            >
              {checking ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <RefreshCw className="size-4" aria-hidden />
              )}
              {checking ? 'Checking...' : 'Check now'}
            </Button>
          ) : null
        }
      />

      <Connection status={status.data} onChanged={status.reload} />

      <div
        role="tablist"
        aria-label="Inbox sections"
        className="mb-4 flex gap-1 border-b border-border"
      >
        {TABS.map((t) => {
          const count = list.data?.counts[t.id];
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'transition-ui -mb-px flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-[13px] text-text-secondary',
                'hover:text-text focus-visible:outline-2 focus-visible:outline-ring',
                tab === t.id && 'border-primary font-medium text-text',
              )}
            >
              {t.label}
              {count ? <span className="tabular text-[11px] text-text-muted">{count}</span> : null}
            </button>
          );
        })}
      </div>

      {tab === 'followups' ? (
        <FollowUpList />
      ) : (
        <Section title={TABS.find((t) => t.id === tab)?.label ?? 'All'} iconName="Inbox">
          <DataState
            status={list.status}
            data={list.data && list.data.threads.length > 0 ? list.data : null}
            loading={<SkeletonRows rows={4} />}
            empty={{ iconName: 'Inbox', ...EMPTY[tab] }}
            error={{ message: list.error?.message, onRetry: list.reload }}
          >
            {(data) => data.threads.map((t) => <Row key={t.id} thread={t} />)}
          </DataState>
        </Section>
      )}
    </>
  );
}

function Row({ thread: t }: { thread: ThreadRow }): React.ReactElement {
  const sender = t.fromName ?? t.fromEmail;
  const open = t.suggestion?.status === 'PENDING';
  return (
    <SectionRow interactive>
      <CompanyAvatar name={t.company?.name ?? sender} logoUrl={null} size="sm" />
      <div className="min-w-0 flex-1">
        <Link
          href={`/inbox/${t.id}`}
          className="block truncate text-[13px] font-medium text-text hover:underline"
        >
          {t.company?.name ?? sender}
          <span className="font-normal text-text-secondary"> · {t.subject || 'No subject'}</span>
        </Link>
        <p className="truncate text-xs text-text-secondary">
          {t.fromName ? `${t.fromName}: ` : ''}
          {t.bodyPreview || 'No text in this message.'}
        </p>
        {t.application ? (
          <p className="truncate text-[11px] text-text-muted">{t.application.title}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <div className="flex items-center gap-1.5">
          {t.isDemo ? <span className="text-[11px] text-text-muted">Demo</span> : null}
          {t.suggestion ? (
            <>
              {open && t.suggestion.ambiguous ? (
                <StatusBadge status={NEEDS_DECISION} />
              ) : (
                <StatusBadge status={REPLY_STATUS[t.suggestion.classification]} />
              )}
              {open ? <span className="text-[11px] text-text-muted">To decide</span> : null}
            </>
          ) : null}
        </div>
        <span className="tabular text-[11px] text-text-muted">
          {formatDateTime(new Date(t.sentAt))}
        </span>
      </div>
    </SectionRow>
  );
}

/** Whether replies can be read, and the one thing to do when they cannot. */
function Connection({
  status,
  onChanged,
}: {
  status: InboxStatus | null;
  onChanged: () => void;
}): React.ReactElement | null {
  const [busy, setBusy] = React.useState(false);
  if (!status) return null;

  async function allow(provider: 'GOOGLE' | 'MICROSOFT'): Promise<void> {
    setBusy(true);
    try {
      const { authUrl } = await apiSend<{ authUrl: string }>(
        'POST',
        `/integrations/${provider.toLowerCase()}/connect`,
        { capability: 'MAIL_READ' },
      );
      window.location.assign(authUrl);
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not start that. Try again.');
      setBusy(false);
      onChanged();
    }
  }

  if (status.canRead) {
    const a = status.account;
    return (
      <div className="mb-4 flex flex-col gap-1">
        <p className="text-xs text-text-secondary">
          Reading replies for {a?.accountEmail}.{' '}
          {a?.lastSyncedAt
            ? `Last checked ${formatDateTime(new Date(a.lastSyncedAt))}.`
            : 'Not checked yet.'}{' '}
          ColdPrep checks every few minutes, and only looks at conversations it started and mail
          from the companies you are tracking.
        </p>
        {a?.lastError ? (
          <p role="alert" className="flex items-start gap-1.5 text-xs text-tone-warning">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {a.lastError}
          </p>
        ) : null}
      </div>
    );
  }

  const provider = status.expired?.provider ?? status.sendAccount?.provider ?? null;
  return (
    <section
      aria-label="Reading replies is off"
      className="mb-4 flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3.5"
    >
      <p className="text-[13px] font-medium text-text">
        {status.expired
          ? 'ColdPrep can no longer read your replies.'
          : 'ColdPrep is not reading your replies yet.'}
      </p>
      <p className="text-xs leading-relaxed text-text-secondary">
        {status.expired?.lastError ??
          'Allow it, and replies to your emails show up here with a suggestion for what each one means. The permission is read-only: ColdPrep cannot send, change or delete anything in your mailbox, it only looks at conversations it started and mail from the companies you track, and you confirm every change it suggests.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {provider ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void allow(provider)}>
            {status.expired ? 'Reconnect' : 'Allow reading replies'}
          </Button>
        ) : (
          <Link
            href="/settings?section=email"
            className="text-xs text-link underline underline-offset-2"
          >
            Connect Gmail or Outlook in Settings first
          </Link>
        )}
      </div>
    </section>
  );
}
