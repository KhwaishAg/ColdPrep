'use client';

import * as React from 'react';
import Link from 'next/link';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDuration } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { TopicBar } from '@/components/preparation/topic-bar';
import type { Hub } from '@/components/preparation/types';

/** How many categories the dashboard draws before pointing at the whole hub. */
const SHOWN = 5;

/**
 * Preparation progress on the dashboard (UI §41, item 5): the overall figure and the bars that
 * need the most work first, from the same study time the hub counts. Below what needs doing
 * today, as the spec orders it, and nothing here asks for anything: it points at the hub.
 */
export function PreparationSection(): React.ReactElement {
  const hub = useApiResource<Hub>('/preparation');
  const needsWork = hub.data
    ? [...hub.data.categories].sort((a, b) => a.progress - b.progress).slice(0, SHOWN)
    : [];

  return (
    <Section
      title="Preparation"
      iconName="BookOpen"
      meta={hub.data && hub.data.categories.length > 0 ? `${hub.data.overall}%` : undefined}
      action={
        <Link
          href="/preparation"
          className="transition-ui text-xs text-text-secondary hover:text-text"
        >
          Open Preparation
        </Link>
      }
    >
      <DataState
        status={hub.status}
        data={hub.data && hub.data.categories.length > 0 ? hub.data : null}
        loading={<SkeletonRows rows={3} withAvatar={false} />}
        empty={{
          iconName: 'BookOpen',
          title: 'No preparation plan yet.',
          description: 'A plan tracks each topic from the study time you log.',
          action: { label: 'Start a plan', href: '/preparation' },
        }}
        error={{ message: hub.error?.message, onRetry: hub.reload }}
      >
        {(data) => (
          <>
            <SectionRow className="flex-col items-stretch gap-3.5 py-3.5">
              {needsWork.map((c) => (
                <TopicBar
                  key={c.category}
                  label={c.label}
                  progress={c.progress}
                  loggedMinutes={c.loggedMinutes}
                  targetMinutes={c.targetMinutes}
                />
              ))}
            </SectionRow>
            <p className="px-4 py-2 text-[11px] text-text-muted">
              {formatDuration(data.weekMinutes)} studied in the last 7 days. Lowest first.
            </p>
          </>
        )}
      </DataState>
    </Section>
  );
}
