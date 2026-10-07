'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/shared/toaster';
import type { ProviderConnection } from '@/components/calendar/types';

/**
 * Onboarding step 4 (UI §44): connect the workflow, email to send from and a calendar.
 * Each is its own permission, asked for on its own, so connecting one never grants the other.
 *
 * Connecting leaves the page for the provider's consent screen and returns to
 * Settings. Onboarding remembers its step, so coming back resumes where the
 * student was.
 */
export function ConnectChoices(): React.ReactElement {
  const connections = useApiResource<ProviderConnection[]>('/integrations');
  const [busy, setBusy] = React.useState<string | null>(null);

  async function connect(
    provider: ProviderConnection,
    capability: 'CALENDAR' | 'MAIL_SEND',
  ): Promise<void> {
    setBusy(`${provider.provider}:${capability}`);
    try {
      const { authUrl } = await apiSend<{ authUrl: string }>(
        'POST',
        `/integrations/${provider.provider.toLowerCase()}/connect`,
        { capability },
      );
      window.location.assign(authUrl);
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : 'Could not start that connection.',
      );
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {(connections.data ?? []).map((provider) => {
        const mailName = provider.provider === 'GOOGLE' ? 'Gmail' : 'Outlook';
        const mailConnected =
          provider.account?.status === 'CONNECTED' &&
          provider.account.capabilities.includes('MAIL_SEND');
        return (
          <Button
            key={`${provider.provider}-mail`}
            variant="secondary"
            disabled={mailConnected || !provider.configured || busy !== null}
            title={
              provider.configured
                ? 'Only to send emails you confirm. It cannot read your inbox.'
                : `${provider.name} is not set up on this ColdPrep yet`
            }
            onClick={() => void connect(provider, 'MAIL_SEND')}
          >
            {mailName}
            <span className="ml-auto flex items-center gap-1 text-[11px] font-normal text-text-muted">
              {mailConnected ? (
                <>
                  <Check className="size-3" aria-hidden /> Connected
                </>
              ) : provider.configured ? (
                'Connect'
              ) : (
                'Not set up'
              )}
            </span>
          </Button>
        );
      })}
      {(connections.data ?? []).map((provider) => {
        const connected =
          provider.account?.status === 'CONNECTED' &&
          provider.account.capabilities.includes('CALENDAR');
        return (
          <Button
            key={provider.provider}
            variant="secondary"
            disabled={connected || !provider.configured || busy !== null}
            title={
              provider.configured
                ? undefined
                : `${provider.name} is not set up on this ColdPrep yet`
            }
            onClick={() => void connect(provider, 'CALENDAR')}
          >
            {provider.calendarName}
            <span className="ml-auto flex items-center gap-1 text-[11px] font-normal text-text-muted">
              {connected ? (
                <>
                  <Check className="size-3" aria-hidden /> Connected
                </>
              ) : provider.configured ? (
                'Connect'
              ) : (
                'Not set up'
              )}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
