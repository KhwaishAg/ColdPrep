'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { MAX_TARGET_MINUTES, MIN_TARGET_MINUTES } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { localDateInput } from '@/components/tasks/types';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import {
  CONFIDENCE_LABELS,
  STATUS_LABELS,
  type PlanDetail,
  type PlanStatus,
  type PlanTopic,
} from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

const message = (e: unknown, fallback: string): string =>
  e instanceof ApiRequestError ? e.message : fallback;

/** Study time on one topic (FR-054). It counts the moment it is saved. */
export function LogStudyDialog({
  planId,
  topic,
  onOpenChange,
  onSaved,
}: {
  planId: string;
  topic: PlanTopic | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  if (!topic) return null;
  return <LogForm planId={planId} topic={topic} onOpenChange={onOpenChange} onSaved={onSaved} />;
}

function LogForm({
  planId,
  topic,
  onOpenChange,
  onSaved,
}: {
  planId: string;
  topic: PlanTopic;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const [minutes, setMinutes] = React.useState('30');
  const [notes, setNotes] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const value = Number(minutes);
    if (!Number.isInteger(value) || value < 1 || value > 600) {
      setError('Enter whole minutes, from 1 to 600.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await apiSend('POST', `/preparation/plans/${planId}/sessions`, {
        topicId: topic.topicId,
        minutes: value,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success(`${value} minutes logged on ${topic.name}`);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setError(message(e, 'Could not log that. Try again.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={`Log study time: ${topic.name}`}
      description="Time you actually spent. The topic’s bar moves by exactly this much."
      submitLabel="Log time"
      pending={pending}
      error={error}
      onSubmit={(e) => void submit(e)}
    >
      <FormField label="Minutes" htmlFor="study-minutes">
        <Input
          id="study-minutes"
          type="number"
          inputMode="numeric"
          min={1}
          max={600}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          autoFocus
        />
      </FormField>
      <FormField label="What you did" htmlFor="study-notes" hint="Optional.">
        <Input
          id="study-notes"
          value={notes}
          maxLength={500}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

/** A topic’s target and how confident the student feels about it. */
export function TopicDialog({
  topic,
  onOpenChange,
  onSaved,
}: {
  topic: PlanTopic | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  if (!topic) return null;
  return <TopicForm topic={topic} onOpenChange={onOpenChange} onSaved={onSaved} />;
}

function TopicForm({
  topic,
  onOpenChange,
  onSaved,
}: {
  topic: PlanTopic;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const [target, setTarget] = React.useState(String(topic.targetMinutes));
  const [confidence, setConfidence] = React.useState<string>(topic.confidence ?? '');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function run(work: () => Promise<unknown>, done: string, fallback: string): Promise<void> {
    setPending(true);
    setError(null);
    try {
      await work();
      toast.success(done);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setError(message(e, fallback));
    } finally {
      setPending(false);
    }
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const value = Number(target);
    if (!Number.isInteger(value) || value < MIN_TARGET_MINUTES || value > MAX_TARGET_MINUTES) {
      setError(`Use whole minutes, from ${MIN_TARGET_MINUTES} to ${MAX_TARGET_MINUTES}.`);
      return;
    }
    void run(
      () =>
        apiSend('PATCH', `/preparation/progress/${topic.progressId}`, {
          targetMinutes: value,
          confidence: confidence === '' ? null : confidence,
        }),
      'Topic updated',
      'Could not save that. Try again.',
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={topic.name}
      description="How much study time counts as ready for this topic, and how you feel about it."
      pending={pending}
      error={error}
      onSubmit={submit}
    >
      <FormField
        label="Target minutes"
        htmlFor="topic-target"
        hint="The bar is the time you have logged out of this."
      >
        <Input
          id="topic-target"
          type="number"
          inputMode="numeric"
          min={MIN_TARGET_MINUTES}
          max={MAX_TARGET_MINUTES}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
      </FormField>
      <FormField label="How confident are you?" htmlFor="topic-confidence">
        <select
          id="topic-confidence"
          value={confidence}
          onChange={(e) => setConfidence(e.target.value)}
          className={selectClass}
        >
          <option value="">Not said</option>
          {Object.entries(CONFIDENCE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </FormField>
      <div className="border-t border-border-subtle pt-3">
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() =>
            void run(
              () => apiSend('DELETE', `/preparation/progress/${topic.progressId}`),
              'Topic removed from the plan',
              'Could not remove that.',
            )
          }
        >
          Remove from this plan
        </Button>
        <p className="mt-1 text-xs text-text-muted">
          The time you logged stays in your study history.
        </p>
      </div>
    </FormDialog>
  );
}

/** Name, status, date and notes for a plan, and deleting it. */
export function PlanSettingsDialog({
  plan,
  open,
  onOpenChange,
  onSaved,
}: {
  plan: PlanDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  if (!open) return null;
  return <SettingsForm plan={plan} onOpenChange={onOpenChange} onSaved={onSaved} />;
}

function SettingsForm({
  plan,
  onOpenChange,
  onSaved,
}: {
  plan: PlanDetail;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const router = useRouter();
  const [title, setTitle] = React.useState(plan.title);
  const [status, setStatus] = React.useState<PlanStatus>(plan.status);
  const [date, setDate] = React.useState(localDateInput(plan.targetDate));
  const [notes, setNotes] = React.useState(plan.notes ?? '');
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiSend('PATCH', `/preparation/plans/${plan.id}`, {
        title: title.trim(),
        status,
        targetDate: date ? new Date(`${date}T09:00:00`).toISOString() : null,
        notes: notes.trim() ? notes.trim() : null,
      });
      toast.success('Plan saved');
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setError(message(e, 'Could not save that. Try again.'));
    } finally {
      setPending(false);
    }
  }

  async function remove(): Promise<void> {
    setPending(true);
    try {
      await apiSend('DELETE', `/preparation/plans/${plan.id}`);
      toast.success('Plan deleted. Your study history is kept.');
      window.dispatchEvent(new Event('coldprep:changed'));
      router.push('/preparation');
    } catch (e) {
      setError(message(e, 'Could not delete that. Try again.'));
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Plan settings"
      pending={pending}
      error={error}
      onSubmit={(e) => void submit(e)}
    >
      <FormField label="Name" htmlFor="plan-name">
        <Input
          id="plan-name"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormField>
      <FormField label="Status" htmlFor="plan-status">
        <select
          id="plan-status"
          value={status}
          onChange={(e) => setStatus(e.target.value as PlanStatus)}
          className={selectClass}
        >
          {(Object.keys(STATUS_LABELS) as PlanStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
              {s === 'ARCHIVED' ? ' (hidden)' : ''}
            </option>
          ))}
        </select>
      </FormField>
      <FormField
        label="Be ready by"
        htmlFor="plan-target"
        hint="Only an active plan counts towards your overall preparation."
      >
        <Input
          id="plan-target"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </FormField>
      <FormField label="Notes" htmlFor="plan-notes">
        <Textarea
          id="plan-notes"
          value={notes}
          maxLength={2000}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>
      <div className="border-t border-border-subtle pt-3">
        {confirming ? (
          <div className="flex items-center gap-2">
            <Button variant="danger" size="sm" disabled={pending} onClick={() => void remove()}>
              Yes, delete this plan
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Keep it
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
            Delete plan
          </Button>
        )}
      </div>
    </FormDialog>
  );
}
