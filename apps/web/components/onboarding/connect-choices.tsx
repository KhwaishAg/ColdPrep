'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/shared/toaster';
import type { ProviderConnection } from '@/components/calendar/types';

/**
 * Onboarding step 4 (UI §44): connect the workflow. The calendars connect for
 * real now; the mailbox buttons stay unavailable until step 4.1 and say so.
 *
 * Connecting leaves the page for the provider's consent screen and returns to
 * Settings. Onboarding remembers its step, so coming back resumes where the
 * student was.
 */
export function ConnectChoices(): React.ReactElement {
  const connections = useApiResource<ProviderConnection[]>('/integrations');
  const [busy, setBusy] = React.useState<string | null>(null);

  async function connect(provider: ProviderConnection): Promise<void> {
    setBusy(provider.provider);
    try {
      const { authUrl } = await apiSend<{ authUrl: string }>(
        'POST',
        `/integrations/${provider.provider.toLowerCase()}/connect`,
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
      {['Gmail', 'Outlook'].map((name) => (
        <Button key={name} variant="secondary" disabled title="Email arrives in a later release">
          {name}
          <span className="ml-auto text-[11px] font-normal text-text-muted">Soon</span>
        </Button>
      ))}
      {(connections.data ?? []).map((provider) => {
        const connected = provider.account?.status === 'CONNECTED';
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
            onClick={() => void connect(provider)}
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
