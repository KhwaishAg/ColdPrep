'use client';

import * as React from 'react';
import {
  STAGE_OUTCOME_LABELS,
  type ApplicationStage,
  type StatusDescriptor,
} from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import { toneClasses } from '@/lib/tones';
import { Icon } from '@/components/shared/icon';
import type { CampusEventRow, ProcessStageRow } from './types';

/**
 * The process stepper (UI §16): PPT, OA, Technical, HR, Offer, with where the
 * student stands.
 *
 * Each node says its state in words and an icon as well as colour (UI §46), and
 * the one still awaiting a result is marked "Current". Stages are buttons that
 * open the result dialog; the Offer node is derived from the application's
 * stage, because an offer is recorded on the application, not on a stage.
 */
const CURRENT: StatusDescriptor = { label: 'Current', icon: 'CircleDot', tone: 'info' };
const NOT_STARTED: StatusDescriptor = { label: 'Not yet', icon: 'Circle', tone: 'neutral' };

function offerState(stage: ApplicationStage | null): StatusDescriptor {
  if (stage === 'OFFER' || stage === 'ACCEPTED') {
    return { label: 'Offer received', icon: 'CheckCircle2', tone: 'success' };
  }
  if (stage === 'REJECTED') return { label: 'Not selected', icon: 'XCircle', tone: 'danger' };
  if (stage === 'WITHDRAWN') return { label: 'Withdrawn', icon: 'MinusCircle', tone: 'neutral' };
  return NOT_STARTED;
}

export function ProcessStepper({
  stages,
  events,
  applicationStage,
  onOpenStage,
}: {
  stages: ProcessStageRow[];
  events: CampusEventRow[];
  applicationStage: ApplicationStage | null;
  onOpenStage: (stage: ProcessStageRow) => void;
}): React.ReactElement {
  // Read once, so the render stays pure.
  const [now] = React.useState(() => Date.now());
  const ordered = [...stages].sort((a, b) => a.sortOrder - b.sortOrder);
  const finished =
    applicationStage === 'OFFER' ||
    applicationStage === 'ACCEPTED' ||
    applicationStage === 'REJECTED' ||
    applicationStage === 'WITHDRAWN';
  const currentId = finished ? undefined : ordered.find((s) => s.outcome === 'PENDING')?.id;
  const offer = offerState(applicationStage);

  return (
    <ol aria-label="Process" className="flex flex-col gap-0 px-4 py-4 md:flex-row md:gap-0">
      {ordered.map((stage) => {
        const isCurrent = stage.id === currentId;
        const state =
          stage.outcome === 'PENDING'
            ? isCurrent
              ? CURRENT
              : NOT_STARTED
            : STAGE_OUTCOME_LABELS[stage.outcome];
        const next = events
          .filter((e) => e.type === stage.kind && new Date(e.startsAt).getTime() >= now - 864e5)
          .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())[0];
        return (
          <Node key={stage.id} state={state} last={false}>
            <button
              type="button"
              onClick={() => onOpenStage(stage)}
              aria-label={`${stage.name}: ${state.label}. Record a result`}
              className="transition-ui rounded-control px-1.5 py-0.5 text-left text-[13px] font-semibold text-text hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring md:text-center"
            >
              {stage.name}
            </button>
            <span className="text-xs text-text-secondary">{state.label}</span>
            {next ? (
              <span className="tabular text-[11px] text-text-muted">
                {formatDateTime(new Date(next.startsAt))}
              </span>
            ) : null}
          </Node>
        );
      })}
      <Node state={offer} last>
        <span className="px-1.5 py-0.5 text-[13px] font-semibold text-text">Offer</span>
        <span className="text-xs text-text-secondary">{offer.label}</span>
      </Node>
    </ol>
  );
}

function Node({
  state,
  last,
  children,
}: {
  state: StatusDescriptor;
  last: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const tone = toneClasses(state.tone);
  return (
    <li
      className={cn(
        'relative flex items-start gap-3 pb-5 last:pb-0 md:flex-1 md:flex-col md:items-center md:gap-2 md:pb-0',
      )}
    >
      {!last ? (
        <>
          <span
            aria-hidden
            className="absolute top-8 bottom-0 left-[15px] w-px bg-border md:hidden"
          />
          <span
            aria-hidden
            className="absolute top-4 left-1/2 hidden h-px w-full bg-border md:block"
          />
        </>
      ) : null}
      <span
        className={cn(
          'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-border',
          tone.text,
        )}
      >
        <Icon name={state.icon} className="size-4" />
      </span>
      <div className="flex min-w-0 flex-col items-start gap-0.5 md:items-center">{children}</div>
    </li>
  );
}
