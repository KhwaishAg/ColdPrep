'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { STAGE_LABELS, classifyChange, type ApplicationStage } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { ApiRequestError, apiSend } from '@/lib/api';
import { countdown } from '@/lib/format';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { Icon } from '@/components/shared/icon';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/shared/toaster';
import { FitBadge } from '@/components/fit/fit-badge';
import type { ApplicationRow } from './types';

/** Columns map one-to-one onto stages, so a drop is exactly a stage change. */
const COLUMNS: ApplicationStage[] = [
  'DISCOVERED',
  'SAVED',
  'APPLIED',
  'CONTACTED',
  'ACKNOWLEDGED',
  'OA_PPT',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'OFFER',
  'REJECTED',
  'WITHDRAWN',
];

/**
 * The off-campus pipeline (UI §18, FR-053 for the pattern).
 *
 * Drag between columns changes the stage through the same endpoint as the stage
 * control, so history stays event-backed (NFR-015). A backward drop is a
 * correction; it is held for an explicit confirmation rather than applied, since
 * a stray drag must not rewrite what happened.
 *
 * Keyboard users are covered by dnd-kit's keyboard sensor (UI §46): focus a card,
 * press space, arrow to a column, space again. Horizontal scroll on small
 * screens, as UI §34 asks, rather than a squeezed desktop layout.
 */
export function PipelineBoard({
  rows,
  onChanged,
}: {
  rows: ApplicationRow[];
  onChanged: () => void;
}): React.ReactElement {
  // Optimistic stage per card, so a drop feels instant and reverts on failure.
  const [overrides, setOverrides] = React.useState<Record<string, ApplicationStage>>({});
  const [dragging, setDragging] = React.useState<ApplicationRow | null>(null);
  const [pendingCorrection, setPendingCorrection] = React.useState<{
    id: string;
    to: ApplicationStage;
  } | null>(null);

  const sensors = useSensors(
    // A small distance, so a plain click still opens the card.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const stageOf = (row: ApplicationRow): ApplicationStage => overrides[row.id] ?? row.stage;

  async function commit(
    id: string,
    to: ApplicationStage,
    confirmCorrection: boolean,
  ): Promise<void> {
    setOverrides((o) => ({ ...o, [id]: to }));
    try {
      await apiSend('POST', `/applications/${id}/events`, { toStage: to, confirmCorrection });
      toast.success(confirmCorrection ? 'Correction recorded' : 'Stage updated');
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not move that. Try again.');
    } finally {
      setOverrides((o) => {
        const next = { ...o };
        delete next[id];
        return next;
      });
    }
  }

  function onDragEnd(event: DragEndEvent): void {
    setDragging(null);
    const to = event.over?.id as ApplicationStage | undefined;
    const row = rows.find((r) => r.id === event.active.id);
    if (!to || !row) return;

    const kind = classifyChange(stageOf(row), to);
    if (kind === 'NONE') return;
    if (kind === 'CORRECTION') {
      setPendingCorrection({ id: row.id, to });
      return;
    }
    void commit(row.id, to, false);
  }

  const pendingRow = pendingCorrection ? rows.find((r) => r.id === pendingCorrection.id) : null;

  return (
    <>
      <DndContext
        sensors={sensors}
        onDragStart={(e: DragStartEvent) =>
          setDragging(rows.find((r) => r.id === e.active.id) ?? null)
        }
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div
          className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-3 lg:mx-0 lg:px-0"
          role="region"
          aria-label="Pipeline board"
          tabIndex={0}
        >
          {COLUMNS.map((stage) => (
            <Column key={stage} stage={stage} cards={rows.filter((r) => stageOf(r) === stage)} />
          ))}
        </div>
        <DragOverlay>{dragging ? <CardBody row={dragging} lifted /> : null}</DragOverlay>
      </DndContext>

      {pendingCorrection && pendingRow ? (
        <div
          role="alertdialog"
          aria-label="Confirm correction"
          className="fixed bottom-5 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 flex-col gap-3 rounded-card border border-border bg-surface-overlay p-4 shadow-overlay"
        >
          <p className="text-[13px] text-text">
            Move <span className="font-medium">{pendingRow.opportunity.company.name}</span> back to{' '}
            <span className="font-medium">{STAGE_LABELS[pendingCorrection.to].label}</span>? That is
            recorded as a correction. The earlier entry stays in its timeline.
          </p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPendingCorrection(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                const c = pendingCorrection;
                setPendingCorrection(null);
                void commit(c.id, c.to, true);
              }}
            >
              Record correction
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Column({
  stage,
  cards,
}: {
  stage: ApplicationStage;
  cards: ApplicationRow[];
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const label = STAGE_LABELS[stage];
  return (
    <section
      ref={setNodeRef}
      aria-label={`${label.label}, ${cards.length}`}
      className={cn(
        'transition-ui flex w-60 shrink-0 flex-col rounded-card border bg-surface-2/60',
        isOver ? 'border-primary bg-accent-surface' : 'border-border',
      )}
    >
      <header className="flex items-center gap-1.5 px-3 py-2.5">
        <Icon name={label.icon} className="size-3.5 text-text-muted" />
        <h3 className="text-xs font-semibold">{label.label}</h3>
        <span className="tabular ml-auto text-xs text-text-muted">{cards.length}</span>
      </header>
      <ul className="flex min-h-16 flex-col gap-2 px-2 pb-2">
        {cards.map((row) => (
          <li key={row.id}>
            <DraggableCard row={row} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DraggableCard({ row }: { row: ApplicationRow }): React.ReactElement {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: row.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={cn('touch-none', isDragging && 'opacity-40')}
    >
      <CardBody row={row} />
    </div>
  );
}

function CardBody({
  row,
  lifted = false,
}: {
  row: ApplicationRow;
  lifted?: boolean;
}): React.ReactElement {
  return (
    <div
      className={cn(
        'transition-ui rounded-control border border-border bg-surface p-2.5',
        lifted ? 'shadow-overlay' : 'hover:border-text-muted/40 hover:shadow-raised',
      )}
    >
      <div className="flex items-center gap-2">
        <CompanyAvatar
          name={row.opportunity.company.name}
          logoUrl={row.opportunity.company.logoUrl}
          size="sm"
        />
        <Link
          href={`/applications/${row.id}`}
          // A drag must not also be a click-through.
          onPointerDown={(e) => e.stopPropagation()}
          className="truncate text-[13px] font-medium text-text hover:underline"
        >
          {row.opportunity.company.name}
        </Link>
      </div>
      <p className="mt-1 truncate text-xs text-text-secondary">{row.opportunity.title}</p>
      {row.opportunity.fitAssessments?.[0] ? (
        <FitBadge
          compact
          score={row.opportunity.fitAssessments[0].score}
          band={row.opportunity.fitAssessments[0].band}
          className="mt-1.5"
        />
      ) : null}
      <p className="tabular mt-1 text-[11px] text-text-muted">
        {countdown(new Date(row.lastActivityAt))}
      </p>
    </div>
  );
}
