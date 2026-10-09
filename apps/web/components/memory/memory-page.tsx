'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { useApiResource } from '@/lib/use-api-resource';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/page-header';
import { SectionStack } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { Metric } from '@/components/shared/metric';
import { Skeleton } from '@/components/shared/skeleton';
import { AddItemDialog, type AddItemTarget } from './add-item-dialog';
import { RecordPromptList } from './record-prompt';
import { RoundCard } from './round-card';
import { RoundDialog } from './round-dialog';
import { WeaknessList } from './weakness-list';
import type { MemoryOverview, RoundDialogTarget } from './types';

/**
 * Placement Memory (UI 27): what every assessment taught you. A card for each round with what
 * was asked, what was struggled with and the lesson, the weaknesses that keep coming back across
 * rounds, and a prompt for rounds that have passed without being recorded.
 */
export function MemoryPage(): React.ReactElement {
  const memory = useApiResource<MemoryOverview>('/memory');
  const [roundTarget, setRoundTarget] = React.useState<RoundDialogTarget | null>(null);
  const [item, setItem] = React.useState<AddItemTarget | null>(null);

  const rounds = memory.data?.rounds ?? [];
  const hasRounds = rounds.length > 0;

  return (
    <>
      <PageHeader
        title="Placement Memory"
        subtitle="Remember what every assessment taught you."
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              disabled={!hasRounds}
              onClick={() => setItem({ kind: 'question' })}
            >
              <Plus className="size-3.5" aria-hidden />
              Add Question
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!hasRounds}
              onClick={() => setItem({ kind: 'lesson' })}
            >
              <Plus className="size-3.5" aria-hidden />
              Add Lesson
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setItem({ kind: 'weakness' })}>
              <Plus className="size-3.5" aria-hidden />
              Add Weakness
            </Button>
            <Button size="sm" variant="primary" onClick={() => setRoundTarget({})}>
              <Plus className="size-3.5" aria-hidden />
              Record a round
            </Button>
          </>
        }
      />

      <DataState
        status={memory.status}
        data={memory.data}
        loading={<MemorySkeleton />}
        error={{ message: memory.error?.message, onRetry: memory.reload }}
        empty={{ iconName: 'Telescope', title: 'Nothing here yet.', description: '' }}
      >
        {(data) => (
          <SectionStack>
            <RecordPromptList due={data.due} onChanged={memory.reload} />

            {data.rounds.length > 0 || data.weaknesses.length > 0 ? (
              <div className="grid grid-cols-3 gap-4 rounded-card border border-border bg-surface p-4">
                <Metric label="Rounds" value={data.stats.rounds} />
                <Metric label="Questions" value={data.stats.questions} />
                <Metric
                  label="Repeated"
                  value={data.stats.repeated}
                  hint="Weaknesses that came up more than once"
                />
              </div>
            ) : null}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="flex min-w-0 flex-col gap-4">
                {data.rounds.length === 0 ? (
                  <div className="rounded-card border border-border bg-surface px-6 py-14 text-center">
                    <p className="text-sm font-semibold text-text">No rounds recorded yet.</p>
                    <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-text-secondary">
                      After an assessment or an interview, write down what you were asked, what
                      tripped you up and what you would do differently. It is the thing you will
                      want before the next one.
                    </p>
                    <Button
                      size="sm"
                      variant="primary"
                      className="mt-3"
                      onClick={() => setRoundTarget({})}
                    >
                      Record a round
                    </Button>
                  </div>
                ) : (
                  data.rounds.map((round) => (
                    <RoundCard
                      key={round.id}
                      round={round}
                      onAdd={setItem}
                      onEdit={() => setRoundTarget({ round })}
                      onChanged={memory.reload}
                    />
                  ))
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-4">
                <WeaknessList
                  weaknesses={data.weaknesses}
                  onAdd={() => setItem({ kind: 'weakness' })}
                  onChanged={memory.reload}
                />
              </div>
            </div>
          </SectionStack>
        )}
      </DataState>

      <RoundDialog
        target={roundTarget}
        onOpenChange={(o) => !o && setRoundTarget(null)}
        onSaved={memory.reload}
      />
      <AddItemDialog
        target={item}
        rounds={rounds}
        onOpenChange={(o) => !o && setItem(null)}
        onSaved={memory.reload}
      />
    </>
  );
}

function MemorySkeleton(): React.ReactElement {
  return (
    <SectionStack>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          {[0, 1].map((i) => (
            <div key={i} className="rounded-card border border-border bg-surface p-4">
              <div className="flex gap-3">
                <Skeleton className="size-8 rounded-[7px]" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-2.5 w-32" />
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="h-3 w-3/5" />
              </div>
            </div>
          ))}
        </div>
        <div className="rounded-card border border-border bg-surface p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-4 h-3 w-full" />
          <Skeleton className="mt-2 h-3 w-4/5" />
        </div>
      </div>
    </SectionStack>
  );
}
