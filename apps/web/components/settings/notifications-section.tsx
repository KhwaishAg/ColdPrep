'use client';

import * as React from 'react';
import { REMINDER_PRESETS } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/shared/toaster';
import type { CalendarPreferences } from '@/components/calendar/types';

/**
 * Settings → Notifications (UI §30, FR-045): whether reminders are delivered, and
 * how far ahead a new event reminds by default. Reminders appear under the bell at
 * the top; email delivery arrives with the mailbox in step 4.1.
 */
export function NotificationsSection(): React.ReactElement {
  const prefs = useApiResource<CalendarPreferences>('/calendar/preferences');

  async function save(body: object): Promise<void> {
    try {
      await apiSend('PATCH', '/calendar/preferences', body);
      prefs.reload();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not save that.');
    }
  }

  return (
    <Section
      title="Notifications"
      iconName="Bell"
      description="Choose what you want reminding about, and how far in advance."
    >
      <DataState
        status={prefs.status}
        data={prefs.data ? { prefs: prefs.data } : null}
        loading={<SkeletonRows rows={2} withAvatar={false} />}
        empty={{ iconName: 'Bell', title: 'Nothing to show.', description: '' }}
        error={{ message: prefs.error?.message, onRetry: prefs.reload }}
      >
        {({ prefs: p }) => (
          <>
            <SectionRow className="items-start">
              <Switch
                id="rem-on"
                checked={p.remindersEnabled}
                onCheckedChange={(checked) => void save({ remindersEnabled: checked })}
                aria-labelledby="rem-on-label"
              />
              <div className="flex flex-col gap-0.5">
                <label
                  id="rem-on-label"
                  htmlFor="rem-on"
                  className="cursor-pointer text-[13px] font-medium text-text"
                >
                  Remind me before events
                </label>
                <span className="text-xs leading-relaxed text-text-secondary">
                  {p.remindersEnabled
                    ? 'On. Reminders appear under the bell at the top.'
                    : 'Off. No reminders are delivered; the ones you have set are kept.'}
                </span>
              </div>
            </SectionRow>

            <SectionRow className="flex-col items-start gap-2">
              <span className="text-[13px] font-medium text-text">New events remind me</span>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Default reminders">
                {REMINDER_PRESETS.map((preset) => {
                  const on = p.defaultReminderOffsets.includes(preset.minutes);
                  return (
                    <label
                      key={preset.minutes}
                      className="transition-ui flex cursor-pointer items-center gap-2 rounded-control border border-border px-2.5 py-1.5 text-xs text-text hover:bg-surface-hover has-[:checked]:border-primary has-[:checked]:bg-accent-surface"
                    >
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={on}
                        onChange={() =>
                          void save({
                            defaultReminderOffsets: on
                              ? p.defaultReminderOffsets.filter((m) => m !== preset.minutes)
                              : [...p.defaultReminderOffsets, preset.minutes],
                          })
                        }
                      />
                      {preset.label}
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-text-muted">
                This applies to events added from now on. You can change the reminders on any event.
              </p>
            </SectionRow>
          </>
        )}
      </DataState>
    </Section>
  );
}
