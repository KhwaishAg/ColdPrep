'use client';

import * as React from 'react';
import { CONNECTION_STATUS_LABELS } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import type { ProviderConnection } from '@/components/calendar/types';

const MAIL_NAMES = { GOOGLE: 'Gmail', MICROSOFT: 'Outlook' } as const;

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

/**
 * Settings → Email Accounts (UI §30, FR-030).
 *
 * Connecting is a redirect to the provider's own consent screen and back. What is asked
 * for is stated up front, in words: permission to send, and nothing that reads. ColdPrep
 * can send an email you confirmed; it cannot open your inbox, your contacts or your files.
 * Reading replies, if you choose it later, is a separate permission you are asked for then.
 */
export function EmailSection(): React.ReactElement {
  const connections = useApiResource<ProviderConnection[]>('/integrations');

  return (
    <Section
      id="email"
      title="Email Accounts"
      iconName="Mail"
      description="Connect Gmail or Outlook so ColdPrep can send the emails you approve."
    >
      <DataState
        status={connections.status}
        data={connections.data}
        loading={<SkeletonRows rows={2} withAvatar={false} />}
        empty={{
          iconName: 'Plug',
          title: 'No providers available.',
          description: 'Nothing can be connected right now.',
        }}
        error={{ message: connections.error?.message, onRetry: connections.reload }}
      >
        {(rows) => (
          <>
            {rows.map((c) => (
              <MailRow key={c.provider} connection={c} reload={connections.reload} />
            ))}
            <p className="px-4 py-3 text-xs leading-relaxed text-text-muted">
              Nothing is ever sent without you confirming it first. ColdPrep sends at most 20 emails
              a day, and no more than 3 in a minute, so a slip cannot become a flood.
            </p>
          </>
        )}
      </DataState>
    </Section>
  );
}

function MailRow({
  connection,
  reload,
}: {
  connection: ProviderConnection;
  reload: () => void;
}): React.ReactElement {
  const { account } = connection;
  const name = MAIL_NAMES[connection.provider];
  const slug = connection.provider.toLowerCase();
  const [busy, setBusy] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const canSend = Boolean(account?.capabilities.includes('MAIL_SEND'));
  const connected = account?.status === 'CONNECTED' && canSend;
  const alsoCalendar = Boolean(account?.capabilities.includes('CALENDAR'));
  const hasRead = Boolean(account?.capabilities.includes('MAIL_READ'));
  const reading = hasRead && account?.status === 'CONNECTED';
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const status = connected
    ? CONNECTION_STATUS_LABELS.CONNECTED
    : account && canSend
      ? CONNECTION_STATUS_LABELS[account.status]
      : CONNECTION_STATUS_LABELS.DISCONNECTED;

  async function connect(): Promise<void> {
    setBusy(true);
    try {
      const { authUrl } = await apiSend<{ authUrl: string }>(
        'POST',
        `/integrations/${slug}/connect`,
        {
          capability: 'MAIL_SEND',
        },
      );
      window.location.assign(authUrl);
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : `Could not start connecting ${name}.`,
      );
      setBusy(false);
    }
  }

  /** Asks for the separate, read-only permission to see replies. */
  async function allowReading(): Promise<void> {
    setBusy(true);
    try {
      const { authUrl } = await apiSend<{ authUrl: string }>(
        'POST',
        `/integrations/${slug}/connect`,
        { capability: 'MAIL_READ' },
      );
      window.location.assign(authUrl);
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : `Could not start connecting ${name}.`,
      );
      setBusy(false);
    }
  }

  /** Deletes the replies ColdPrep has stored (NFR-008). */
  async function deleteSynced(): Promise<void> {
    setBusy(true);
    try {
      const { deleted } = await apiSend<{ deleted: number }>('DELETE', '/inbox/synced');
      toast.success(
        deleted === 0
          ? 'There was no synced email to delete.'
          : `Deleted ${deleted} synced message${deleted === 1 ? '' : 's'}.`,
      );
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not delete that.');
    } finally {
      setBusy(false);
      setConfirmingDelete(false);
    }
  }

  async function disconnect(): Promise<void> {
    setBusy(true);
    try {
      const result = await apiSend<{ message: string }>('DELETE', `/integrations/${slug}`);
      toast.message(`${connection.name} disconnected`, {
        description: result.message,
        duration: 12_000,
      });
      announceChange();
      reload();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not disconnect that.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <SectionRow className="flex-wrap items-start gap-y-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-text">{name}</span>
          <StatusBadge status={status} />
        </div>
        {!connection.configured ? (
          <p className="text-xs text-text-secondary">
            {connection.name} is not set up on this ColdPrep yet. Add its credentials to the
            environment to turn it on.
          </p>
        ) : account && canSend ? (
          <>
            <p className="text-xs text-text-secondary">
              Sends from {account.email} · connected {formatDate(new Date(account.connectedAt))}
            </p>
            <p className="text-xs text-text-muted">
              Permission to send only. ColdPrep cannot read your inbox.
            </p>
            {account.lastError ? (
              <p className="text-xs text-tone-warning">{account.lastError}</p>
            ) : null}
          </>
        ) : (
          <p className="text-xs leading-relaxed text-text-secondary">
            ColdPrep asks only to send email as you, after you confirm each one. It cannot read your
            mail, contacts or files.
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        {connection.configured && (!connected || account?.status !== 'CONNECTED') ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void connect()}>
            {account && canSend ? 'Reconnect' : `Connect ${name}`}
          </Button>
        ) : null}
        {account && (canSend || hasRead) && account.status !== 'DISCONNECTED' ? (
          confirming ? (
            <>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void disconnect()}>
                Confirm disconnect
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Disconnect
            </Button>
          )
        ) : null}
      </div>

      {connection.configured ? (
        <div className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border-subtle pt-2">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-text-secondary">
            {reading
              ? 'Replies: ColdPrep checks for replies to your emails and for mail from the companies you track, read-only, and shows them in the Placement Inbox.'
              : 'Replies: not read. Allow it to see replies in the Placement Inbox. This is a separate, read-only permission: ColdPrep cannot send, change or delete anything in your mailbox with it.'}
          </p>
          {reading ? (
            confirmingDelete ? (
              <>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => void deleteSynced()}
                >
                  Confirm delete
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmingDelete(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete synced email
              </Button>
            )
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void allowReading()}
            >
              {hasRead ? 'Reconnect to read replies' : 'Allow reading replies'}
            </Button>
          )}
          {confirmingDelete ? (
            <p className="basis-full text-xs leading-relaxed text-text-muted">
              This deletes every reply ColdPrep has stored, and the suggestions made from them.
              Emails you sent from ColdPrep stay. Replies you have already confirmed stay on your
              applications' timelines.
            </p>
          ) : null}
        </div>
      ) : null}

      {confirming ? (
        <p className="basis-full rounded-control bg-surface-2 px-3 py-2 text-xs leading-relaxed text-text-secondary">
          ColdPrep will delete the stored tokens
          {connection.revocation === 'AUTOMATIC'
            ? ` and revoke its access at ${connection.name}.`
            : `. ${connection.name} gives no way to revoke access from outside, so you will also need to remove ColdPrep from your ${connection.name} account permissions.`}{' '}
          {alsoCalendar
            ? `This also disconnects your ${connection.name} calendar, because it is the same connection. Emails already sent stay sent.`
            : 'Emails already sent stay sent.'}
          {hasRead ? ' Replies ColdPrep read from your inbox are deleted too.' : ''}
        </p>
      ) : null}
    </SectionRow>
  );
}
