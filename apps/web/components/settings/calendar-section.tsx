'use client';

import * as React from 'react';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Section, SectionRow } from '@/components/layout/section';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/shared/toaster';
import { ProviderConnections } from '@/components/calendar/provider-connections';
import {
  usableCalendar,
  type CalendarPreferences,
  type ProviderConnection,
} from '@/components/calendar/types';

const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

const CONNECT_ERRORS: Record<string, string> = {
  denied: 'You chose not to connect. Nothing was changed.',
  invalid: 'That connection attempt expired or did not come from you. Try connecting again.',
  failed: 'The provider did not complete the connection. Try again.',
  partial:
    'You did not allow the permission ColdPrep asked for, so nothing was connected. Try again and leave the box ticked.',
};

/**
 * Tells the student how a connection attempt ended, once, after the provider
 * sends them back to Settings, then clears the markers from the address so a
 * refresh does not repeat it.
 */
function useConnectionOutcome(): void {
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('connected');
    const error = params.get('connect_error');
    const section = params.get('section');
    if (!connected && !error && !section) return;

    if (connected) {
      const provider = connected === 'google' ? 'Google' : 'Microsoft';
      toast.success(
        section === 'email'
          ? `${connected === 'google' ? 'Gmail' : 'Outlook'} connected for sending`
          : `${provider} connected`,
      );
    }
    if (error) toast.error(CONNECT_ERRORS[error] ?? CONNECT_ERRORS.failed);
    if (section) document.getElementById(section)?.scrollIntoView({ block: 'start' });
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
}

/** Settings → Calendar (UI §30): which calendar, and whether to mirror everything. */
export function CalendarSection(): React.ReactElement {
  useConnectionOutcome();
  const prefs = useApiResource<CalendarPreferences>('/calendar/preferences');
  const connections = useApiResource<ProviderConnection[]>('/integrations');
  const connected = (connections.data ?? []).filter(
    (c) => c.account?.status === 'CONNECTED' && c.account.capabilities.includes('CALENDAR'),
  );
  const target = usableCalendar(connections.data);

  async function save(body: object): Promise<void> {
    try {
      await apiSend('PATCH', '/calendar/preferences', body);
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not save that.');
    }
  }

  return (
    <Section
      id="calendar"
      title="Calendar"
      iconName="CalendarDays"
      description="Mirror assessments and interviews into Google Calendar or Outlook."
    >
      <ProviderConnections />

      {target && prefs.data ? (
        <>
          {connected.length > 1 ? (
            <SectionRow>
              <label htmlFor="cal-target" className="w-40 shrink-0 text-xs text-text-muted">
                Add events to
              </label>
              <select
                id="cal-target"
                value={prefs.data.calendarAccountId ?? ''}
                onChange={(e) => void save({ calendarAccountId: e.target.value || null })}
                className="h-9 rounded-control border border-border bg-surface px-2 text-[13px] text-text"
              >
                {connected.map((c) => (
                  <option key={c.account!.id} value={c.account!.id}>
                    {c.calendarName} ({c.account!.email})
                  </option>
                ))}
              </select>
            </SectionRow>
          ) : null}
          <SectionRow className="items-start">
            <Switch
              id="cal-auto"
              checked={prefs.data.calendarAutoSync}
              onCheckedChange={(checked) => void save({ calendarAutoSync: checked })}
              aria-labelledby="cal-auto-label"
            />
            <div className="flex flex-col gap-0.5">
              <label
                id="cal-auto-label"
                htmlFor="cal-auto"
                className="cursor-pointer text-[13px] font-medium text-text"
              >
                Add every new event to my calendar automatically
              </label>
              <span className="text-xs leading-relaxed text-text-secondary">
                {prefs.data.calendarAutoSync
                  ? 'On. New assessments and interviews are copied to your calendar as they are added.'
                  : 'Off. Events stay in ColdPrep until you choose “Add to calendar” on one.'}{' '}
                ColdPrep stays the record; the calendar entry is a copy.
              </span>
            </div>
          </SectionRow>
        </>
      ) : null}
    </Section>
  );
}
