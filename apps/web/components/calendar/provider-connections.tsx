'use client';

import * as React from 'react';
import { CONNECTION_STATUS_LABELS, PROVIDER_LABELS } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import type { ProviderConnection } from './types';

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

/**
 * Google and Microsoft, and whether each is connected (UI §30).
 *
 * Connecting is a redirect to the provider's own consent screen and back. What is
 * asked for is stated up front, in words: calendar events and nothing else, so
 * the student knows what they are agreeing to before they leave. Disconnecting
 * says exactly what happened, including the case a provider gives no way to
 * revoke from outside (SRS NFR-006).
 */
export function ProviderConnections(): React.ReactElement {
  const connections = useApiResource<ProviderConnection[]>('/integrations');

  return (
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
          {rows.map((connection) => (
            <ConnectionRow key={connection.provider} connection={connection} />
          ))}
        </>
      )}
    </DataState>
  );
}

function ConnectionRow({ connection }: { connection: ProviderConnection }): React.ReactElement {
  // One connection can hold calendar, email, or both: this row is about the calendar.
  const account =
    connection.account && connection.account.capabilities.includes('CALENDAR')
      ? connection.account
      : null;
  const [busy, setBusy] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const slug = connection.provider.toLowerCase();
  const connected = account?.status === 'CONNECTED';
  const calendar = useApiResource<{ name: string; timezone: string }>(
    connected ? `/integrations/${slug}/calendar` : null,
  );

  async function connect(): Promise<void> {
    setBusy(true);
    try {
      const { authUrl } = await apiSend<{ authUrl: string }>(
        'POST',
        `/integrations/${slug}/connect`,
      );
      window.location.assign(authUrl);
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError
          ? error.message
          : `Could not start connecting ${connection.name}.`,
      );
      setBusy(false);
    }
  }

  async function disconnect(): Promise<void> {
    setBusy(true);
    try {
      const result = await apiSend<{ message: string; revocation: string; manageUrl: string }>(
        'DELETE',
        `/integrations/${slug}`,
      );
      toast.message(`${connection.name} disconnected`, {
        description: result.message,
        duration: 12_000,
      });
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not disconnect that.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const status = account
    ? CONNECTION_STATUS_LABELS[account.status]
    : CONNECTION_STATUS_LABELS.DISCONNECTED;

  return (
    <SectionRow className="flex-wrap items-start gap-y-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-text">
            {PROVIDER_LABELS[connection.provider].calendar}
          </span>
          <StatusBadge status={status} />
        </div>

        {!connection.configured ? (
          <p className="text-xs text-text-secondary">
            {connection.name} is not set up on this ColdPrep yet. Add its credentials to the
            environment to turn it on.
          </p>
        ) : account ? (
          <>
            <p className="text-xs text-text-secondary">
              {account.email} · connected {formatDate(new Date(account.connectedAt))}
              {connected && calendar.data ? ` · writes to “${calendar.data.name}”` : ''}
            </p>
            {account.lastError ? (
              <p className="text-xs text-tone-warning">{account.lastError}</p>
            ) : null}
          </>
        ) : (
          <p className="text-xs text-text-secondary">
            ColdPrep asks only to add, change and remove calendar events. It cannot read your mail,
            files or contacts.
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        {connection.configured &&
        (!account ||
          account.status === 'EXPIRED' ||
          account.status === 'ERROR' ||
          account.status === 'REVOKED') ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void connect()}>
            {account ? 'Reconnect' : 'Connect'}
          </Button>
        ) : null}
        {account && account.status !== 'DISCONNECTED' ? (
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

      {confirming ? (
        <p className="basis-full rounded-control bg-surface-2 px-3 py-2 text-xs leading-relaxed text-text-secondary">
          {connection.revocation === 'AUTOMATIC'
            ? `ColdPrep will revoke its access at ${connection.name} and delete the stored tokens. Events already on your calendar stay there.`
            : `ColdPrep will delete the stored tokens. ${connection.name} gives no way to revoke access from outside, so you will also need to remove ColdPrep from your ${connection.name} account permissions. Events already on your calendar stay there.`}
        </p>
      ) : null}
    </SectionRow>
  );
}
