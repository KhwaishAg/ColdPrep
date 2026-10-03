'use client';

import * as React from 'react';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { humanise } from '@coldprep/shared';

interface ActivityEvent {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  ipAddress: string | null;
}

/**
 * UI §30 → Privacy. "Make privacy settings extremely clear."
 *
 * Two parts, both plain statements rather than toggles: what ColdPrep does with
 * the student's data, and the audit trail SRS §8.2 keeps — shown to the person
 * it is kept about, because an audit log nobody can read protects the system
 * rather than the user.
 */
export function PrivacySection(): React.ReactElement {
  const activity = useApiResource<ActivityEvent[]>('/me/activity?limit=15');

  return (
    <Section
      title="Privacy"
      iconName="ShieldCheck"
      description="What ColdPrep does with your data, in plain terms."
    >
      {PROMISES.map((promise) => (
        <SectionRow key={promise.title} className="items-start">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] font-medium text-text">{promise.title}</span>
            <span className="text-xs leading-relaxed text-text-secondary">{promise.body}</span>
          </div>
        </SectionRow>
      ))}

      <div className="border-t border-border">
        <div className="flex items-center justify-between px-4 pt-3 pb-1">
          <span className="eyebrow">Recent account activity</span>
          <button
            type="button"
            onClick={activity.reload}
            className="transition-ui text-[11px] text-text-muted hover:text-text"
          >
            Refresh
          </button>
        </div>

        <DataState
          status={activity.status}
          data={activity.data}
          loading={<SkeletonRows rows={3} withAvatar={false} />}
          empty={{
            iconName: 'ShieldCheck',
            title: 'Nothing recorded yet.',
            description: 'Sign-ins and other sensitive actions will show up here.',
          }}
          error={{ message: activity.error?.message, onRetry: activity.reload }}
        >
          {(rows) => (
            <ul>
              {rows.map((event) => (
                <li
                  key={event.id}
                  className="flex items-center gap-3 border-b border-border-subtle px-4 py-2 last:border-b-0"
                >
                  <span className="flex-1 text-xs text-text">{humanise(event.action)}</span>
                  {event.ipAddress ? (
                    <span className="tabular text-[11px] text-text-muted">{event.ipAddress}</span>
                  ) : null}
                  <span className="tabular w-36 text-right text-[11px] text-text-muted">
                    {formatDateTime(new Date(event.createdAt))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataState>
      </div>
    </Section>
  );
}

const PROMISES: readonly { title: string; body: string }[] = [
  {
    title: 'Your data is yours alone',
    body: 'Nobody else can see your applications, companies, emails or notes. Every request is checked against your account on the server.',
  },
  {
    title: 'No email leaves without you',
    body: 'Every send asks you to confirm immediately beforehand, and shows the exact text that will go out.',
  },
  {
    title: 'Only the mail ColdPrep needs',
    body: 'When you connect a mailbox, it reads the threads it started so it can match replies. Not the rest of your inbox.',
  },
  {
    title: 'Suggestions stay suggestions',
    body: 'A drafted email or a suggested status change is a draft until you accept it. You can edit or delete any of it.',
  },
  {
    title: 'You can take it all back',
    body: 'Disconnect an account and the stored tokens are deleted. Export or delete everything from this page.',
  },
];
