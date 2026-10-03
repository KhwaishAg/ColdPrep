'use client';

import * as React from 'react';
import { STAGE_OUTCOMES, STAGE_OUTCOME_LABELS, type StageOutcome } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Icon } from '@/components/shared/icon';
import { toast } from '@/components/shared/toaster';
import type { ProcessStageRow } from './types';

/**
 * Records the result of one stage (FR-013).
 *
 * The first result is a plain one. Changing a result that is already recorded
 * is a correction (FR-015): the dialog says so before it happens, and the
 * earlier result stays in the history.
 */
export function StageDialog({
  stage,
  onOpenChange,
  onSaved,
}: {
  stage: ProcessStageRow | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  return stage ? <Form stage={stage} onOpenChange={onOpenChange} onSaved={onSaved} /> : null;
}

function Form({
  stage,
  onOpenChange,
  onSaved,
}: {
  stage: ProcessStageRow;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const isCorrection = stage.outcome !== 'PENDING';
  const [outcome, setOutcome] = React.useState<StageOutcome>(
    isCorrection ? stage.outcome : 'CLEARED',
  );
  const [notes, setNotes] = React.useState(stage.notes ?? '');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function removeStage(): Promise<void> {
    setPending(true);
    try {
      await apiSend('DELETE', `/campus/stages/${stage.id}`);
      toast.success('Stage removed');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not remove that stage.');
    } finally {
      setPending(false);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiSend('POST', `/campus/stages/${stage.id}/outcome`, {
        outcome,
        notes,
        confirmCorrection: isCorrection,
      });
      toast.success(isCorrection ? 'Correction recorded' : 'Result recorded');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setPending(false);
    }
  }

  const options = STAGE_OUTCOMES.filter((o) => o !== 'PENDING' || isCorrection);

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={stage.name}
      description={isCorrection ? 'Change the result you recorded.' : 'How did it go?'}
      submitLabel={isCorrection ? 'Record correction' : 'Record result'}
      onSubmit={(e) => void save(e)}
      pending={pending || outcome === stage.outcome}
      error={error}
    >
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-[13px] font-medium text-text">Result</legend>
        {options.map((o) => {
          const status = STAGE_OUTCOME_LABELS[o];
          return (
            <label
              key={o}
              className="transition-ui flex cursor-pointer items-center gap-2.5 rounded-control border border-border px-3 py-2 text-[13px] text-text hover:bg-surface-hover has-[:checked]:border-primary has-[:checked]:bg-accent-surface"
            >
              <input
                type="radio"
                name="outcome"
                value={o}
                checked={outcome === o}
                onChange={() => setOutcome(o)}
                className="accent-primary"
              />
              <Icon name={status.icon} className="size-4 text-text-secondary" />
              {status.label}
            </label>
          );
        })}
      </fieldset>

      {!isCorrection ? (
        <div>
          <Button type="button" size="sm" variant="ghost" onClick={() => void removeStage()}>
            Remove this stage
          </Button>
        </div>
      ) : null}

      {isCorrection ? (
        <p className="rounded-control bg-surface-2 px-3 py-2 text-xs leading-relaxed text-text-secondary">
          This changes a result you already recorded, so it is kept as a correction. The earlier
          result stays in the history.
        </p>
      ) : null}

      <FormField
        label="Notes"
        htmlFor="so-notes"
        hint="Optional. Cut-off, feedback, what to improve."
      >
        <Textarea id="so-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}
