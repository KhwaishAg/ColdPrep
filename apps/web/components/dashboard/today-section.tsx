'use client';

import * as React from 'react';
import Link from 'next/link';
import { PRIORITY_ORDER } from '@coldprep/shared';
import { useApiResource } from '@/lib/use-api-resource';
import { Section } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { TaskRowItem } from '@/components/tasks/task-row';
import { setTaskDone } from '@/components/tasks/today-page';
import type { TodayData } from '@/components/tasks/types';

/** How many tasks the dashboard shows before pointing at the full Today page. */
const SHOWN = 5;

/**
 * Today on the dashboard (UI §12, FR-041): the placement priorities for today,
 * most important first, each with a checkbox, its category and estimate, the
 * company it is about and how much it matters. Ticking one plays the completion
 * animation and updates the progress count.
 */
export function TodaySection(): React.ReactElement {
  const [timeZone] = React.useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const today = useApiResource<TodayData>(`/tasks/today?tz=${encodeURIComponent(timeZone)}`);

  return (
    <Section
      title="Today"
      iconName="CheckSquare"
      description="Your placement priorities for today."
      meta={today.data ? `${today.data.progress.done}/${today.data.progress.total}` : undefined}
      action={
        <Link href="/today" className="transition-ui text-xs text-text-secondary hover:text-text">
          Open Today
        </Link>
      }
    >
      <DataState
        status={today.status}
        data={today.data ? { today: today.data } : null}
        loading={<SkeletonRows rows={3} />}
        empty={{ iconName: 'CheckSquare', title: '', description: '' }}
        error={{ message: today.error?.message, onRetry: today.reload }}
      >
        {({ today: data }) => {
          // Most important first; finished ones sink to the bottom of what is shown.
          const ordered = PRIORITY_ORDER.flatMap((p) => data.groups[p]).sort(
            (a, b) => Number(a.status === 'DONE') - Number(b.status === 'DONE'),
          );
          const shown = ordered.slice(0, SHOWN);
          return ordered.length === 0 ? (
            <p className="px-4 py-6 text-center text-[13px] text-text-secondary">
              Nothing due today.{' '}
              <Link href="/tasks" className="text-link underline underline-offset-2">
                Plan your week
              </Link>{' '}
              or add a task from Quick add.
            </p>
          ) : (
            <>
              <ul>
                {shown.map((task) => (
                  <TaskRowItem
                    key={`${task.id}:${task.status}`}
                    task={task}
                    compact
                    onToggle={(done) => setTaskDone(task.id, done)}
                  />
                ))}
              </ul>
              {ordered.length > SHOWN ? (
                <div className="border-t border-border-subtle px-4 py-2 text-xs text-text-muted">
                  <Link href="/today" className="hover:text-text">
                    {ordered.length - SHOWN} more on your Today page
                  </Link>
                </div>
              ) : null}
            </>
          );
        }}
      </DataState>
    </Section>
  );
}
