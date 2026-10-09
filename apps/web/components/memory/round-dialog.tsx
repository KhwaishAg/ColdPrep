'use client';

import * as React from 'react';
import {
  ASSESSMENT_TYPES,
  ASSESSMENT_TYPE_LABELS,
  CONFIDENCE_RATINGS,
  CONFIDENCE_RATING_LABELS,
  STAGE_OUTCOMES,
  ROUND_OUTCOME_LABELS,
  type AssessmentType,
  type ConfidenceRating,
  type StageOutcome,
} from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Input, Textarea } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import type { ApplicationRow } from '@/components/applications/types';
import { lines, localDateTimeInput, type Round, type RoundDialogTarget } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/**
 * Record a round, or change one (FR-062): which application, what kind, when, how it felt, how
 * it went, and what was asked, struggled with and learned. A new record takes the last three as
 * lines, since that is how a student writes them straight after; each can be edited on the
 * round's card afterwards.
 */
export function RoundDialog({
  target,
  onOpenChange,
  onSaved,
}: {
  target: RoundDialogTarget | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (round: Round) => void;
}): React.ReactElement | null {
  if (!target) return null;
  return <Form target={target} onOpenChange={onOpenChange} onSaved={onSaved} />;
}

function Form({
  target,
  onOpenChange,
  onSaved,
}: {
  target: RoundDialogTarget;
  onOpenChange: (open: boolean) => void;
  onSaved: (round: Round) => void;
}): React.ReactElement {
  const editing = target.round;
  const applications = useApiResource<ApplicationRow[]>(
    editing || target.applicationId ? null : '/applications',
  );
  const [applicationId, setApplicationId] = React.useState(
    editing?.application.id ?? target.applicationId ?? '',
  );
  const [type, setType] = React.useState<AssessmentType>(
    editing?.type ?? target.type ?? 'TECHNICAL_INTERVIEW',
  );
  const [when, setWhen] = React.useState(() =>
    localDateTimeInput(editing?.occurredAt ?? target.occurredAt ?? new Date()),
  );
  const [confidence, setConfidence] = React.useState<ConfidenceRating | ''>(
    editing?.confidence ?? '',
  );
  const [outcome, setOutcome] = React.useState<StageOutcome>(
    editing?.outcome ?? target.outcome ?? 'PENDING',
  );
  const [platform, setPlatform] = React.useState(editing?.platform ?? '');
  const [duration, setDuration] = React.useState(
    editing?.durationMinutes ? String(editing.durationMinutes) : '',
  );
  const [asked, setAsked] = React.useState('');
  const [struggled, setStruggled] = React.useState('');
  const [learned, setLearned] = React.useState('');
  const [mistakes, setMistakes] = React.useState(editing?.mistakes ?? '');
  const [notes, setNotes] = React.useState(editing?.notes ?? '');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!editing && !applicationId) {
      setError('Choose the application this round was for.');
      return;
    }
    const minutes = duration.trim() ? Number(duration) : null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) {
      setError('Use whole minutes for how long it lasted.');
      return;
    }
    const common = {
      type,
      occurredAt: new Date(when).toISOString(),
      outcome,
      confidence: confidence || (editing ? null : undefined),
      platform: platform.trim() || (editing ? null : undefined),
      durationMinutes: minutes ?? (editing ? null : undefined),
      mistakes: mistakes.trim() || (editing ? null : undefined),
      notes: notes.trim() || (editing ? null : undefined),
    };
    setPending(true);
    try {
      const saved = editing
        ? await apiSend<Round>('PATCH', `/memory/rounds/${editing.id}`, common)
        : await apiSend<Round>('POST', '/memory/rounds', {
            ...common,
            applicationId,
            ...(target.calendarEventId ? { calendarEventId: target.calendarEventId } : {}),
            questions: lines(asked).map((text) => ({ text })),
            lessons: lines(learned).map((text) => ({ text })),
            weaknesses: lines(struggled).map((label) => ({ label })),
          });
      toast.success(editing ? 'Round saved' : 'Round recorded');
      window.dispatchEvent(new Event('coldprep:changed'));
      onOpenChange(false);
      onSaved(saved);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not save that. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      wide
      title={editing ? 'Edit this round' : 'Record a round'}
      description="While you still remember it. Only you see this."
      submitLabel={editing ? 'Save' : 'Record round'}
      pending={pending}
      error={error}
      onSubmit={(e) => void submit(e)}
    >
      {editing || target.applicationId ? null : (
        <FormField label="Which application?" htmlFor="round-application">
          <select
            id="round-application"
            value={applicationId}
            onChange={(e) => setApplicationId(e.target.value)}
            className={selectClass}
          >
            <option value="">Choose one…</option>
            {(applications.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.opportunity.company.name} · {a.opportunity.title}
              </option>
            ))}
          </select>
        </FormField>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="What was it?" htmlFor="round-type">
          <select
            id="round-type"
            value={type}
            onChange={(e) => setType(e.target.value as AssessmentType)}
            className={selectClass}
          >
            {ASSESSMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ASSESSMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="When" htmlFor="round-when">
          <Input
            id="round-when"
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
        </FormField>
        <FormField label="How did it feel?" htmlFor="round-confidence">
          <select
            id="round-confidence"
            value={confidence}
            onChange={(e) => setConfidence(e.target.value as ConfidenceRating | '')}
            className={selectClass}
          >
            <option value="">Not said</option>
            {CONFIDENCE_RATINGS.map((c) => (
              <option key={c} value={c}>
                {CONFIDENCE_RATING_LABELS[c]}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="How did it go?" htmlFor="round-outcome">
          <select
            id="round-outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as StageOutcome)}
            className={selectClass}
          >
            {STAGE_OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {ROUND_OUTCOME_LABELS[o]}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Platform" htmlFor="round-platform" hint="Optional. HackerRank, Meet…">
          <Input
            id="round-platform"
            value={platform}
            maxLength={80}
            onChange={(e) => setPlatform(e.target.value)}
          />
        </FormField>
        <FormField label="Minutes it lasted" htmlFor="round-duration" hint="Optional.">
          <Input
            id="round-duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={1440}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </FormField>
      </div>

      {editing ? null : (
        <>
          <FormField
            label="What were you asked?"
            htmlFor="round-asked"
            hint="One question per line. Add answers on the card afterwards."
          >
            <Textarea
              id="round-asked"
              value={asked}
              onChange={(e) => setAsked(e.target.value)}
              className="min-h-20"
            />
          </FormField>
          <FormField
            label="What did you struggle with?"
            htmlFor="round-struggled"
            hint="One per line. The same thing again later is counted as a repeat."
          >
            <Textarea
              id="round-struggled"
              value={struggled}
              onChange={(e) => setStruggled(e.target.value)}
              className="min-h-16"
            />
          </FormField>
          <FormField
            label="What did it teach you?"
            htmlFor="round-learned"
            hint="One lesson per line."
          >
            <Textarea
              id="round-learned"
              value={learned}
              onChange={(e) => setLearned(e.target.value)}
              className="min-h-16"
            />
          </FormField>
        </>
      )}

      <FormField label="What went wrong" htmlFor="round-mistakes" hint="Optional.">
        <Textarea
          id="round-mistakes"
          value={mistakes}
          maxLength={2000}
          onChange={(e) => setMistakes(e.target.value)}
          className="min-h-16"
        />
      </FormField>
      <FormField label="Anything else" htmlFor="round-notes" hint="Optional.">
        <Textarea
          id="round-notes"
          value={notes}
          maxLength={4000}
          onChange={(e) => setNotes(e.target.value)}
          className="min-h-16"
        />
      </FormField>
    </FormDialog>
  );
}
