'use client';

import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { RoundDialog } from './round-dialog';
import { ROUND_OUTCOME_STATUS } from './status';
import type { Round, RoundDialogTarget } from './types';

/**
 * The rounds recorded for one application (SRS 12.5), on its Overview: what kind, when, how it
 * went, what was asked and the first lesson, with a way to record the next. The whole record,
 * with every question and lesson, is on Placement Memory.
 */
export function ApplicationMemory({
  applicationId,
  onRecorded,
}: {
  applicationId: string;
  /** Reloads whatever shows the application's timeline, which gains a line. */
  onRecorded: () => void;
}): React.ReactElement {
  const rounds = useApiResource<Round[]>(`/memory/for?applicationId=${applicationId}`);
  const [target, setTarget] = React.useState<RoundDialogTarget | null>(null);

  return (
    <>
      <Section
        title="Placement Memory"
        iconName="Telescope"
        meta={rounds.data && rounds.data.length > 0 ? String(rounds.data.length) : undefined}
        action={
          <Button size="sm" variant="secondary" onClick={() => setTarget({ applicationId })}>
            <Plus className="size-3.5" aria-hidden />
            Record a round
          </Button>
        }
      >
        <DataState
          status={rounds.status}
          data={rounds.data}
          loading={<SkeletonRows rows={2} withAvatar={false} />}
          error={{ onRetry: rounds.reload }}
          empty={{
            iconName: 'Telescope',
            title: 'No rounds recorded for this application.',
            description:
              'After an assessment or interview, record what was asked and what you learned.',
            action: { label: 'Record a round', onClick: () => setTarget({ applicationId }) },
          }}
        >
          {(list) => (
            <>
              {list.map((r) => (
                <SectionRow key={r.id} className="items-start py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-text">{r.typeLabel}</p>
                    <p className="text-xs text-text-secondary">
                      {formatDate(new Date(r.occurredAt))} · {r.questions.length} question
                      {r.questions.length === 1 ? '' : 's'}
                      {r.lessons[0] ? ` · ${r.lessons[0].text}` : ''}
                    </p>
                  </div>
                  <StatusBadge status={ROUND_OUTCOME_STATUS[r.outcome]} />
                </SectionRow>
              ))}
              <p className="border-t border-border-subtle px-4 py-2 text-xs">
                <Link href="/memory" className="text-link underline underline-offset-2">
                  Open Placement Memory
                </Link>
              </p>
            </>
          )}
        </DataState>
      </Section>
      <RoundDialog
        target={target}
        onOpenChange={(o) => !o && setTarget(null)}
        onSaved={() => {
          rounds.reload();
          onRecorded();
        }}
      />
    </>
  );
}
