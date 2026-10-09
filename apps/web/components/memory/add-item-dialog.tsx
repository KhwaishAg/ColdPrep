'use client';

import * as React from 'react';
import { SEVERITY_STATUS, WEAKNESS_SEVERITIES, type WeaknessSeverity } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Input, Textarea } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import type { CatalogueTopic } from '@/components/preparation/types';
import type { Round } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

export type AddItemTarget =
  | { kind: 'question' | 'lesson' | 'weakness'; roundId?: string }
  | { kind: 'edit-question'; question: Round['questions'][number]; roundId: string }
  | { kind: 'edit-lesson'; lesson: Round['lessons'][number]; roundId: string };

const COPY = {
  question: { title: 'Add a question', submit: 'Add question', done: 'Question added' },
  'edit-question': { title: 'Edit the question', submit: 'Save', done: 'Question saved' },
  lesson: { title: 'Add a lesson', submit: 'Add lesson', done: 'Lesson added' },
  'edit-lesson': { title: 'Edit the lesson', submit: 'Save', done: 'Lesson saved' },
  weakness: { title: 'Add a weakness', submit: 'Add weakness', done: 'Weakness noted' },
} as const;

/**
 * Add a question, a lesson or a weakness (UI 27), to a round's card or from the top of the page,
 * where the round is chosen. A weakness need not belong to a round, and one with words the
 * student already used is counted as a repeat instead of being listed twice (FR-063).
 */
export function AddItemDialog({
  target,
  rounds,
  onOpenChange,
  onSaved,
}: {
  target: AddItemTarget | null;
  rounds: Round[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  if (!target) return null;
  return <Form target={target} rounds={rounds} onOpenChange={onOpenChange} onSaved={onSaved} />;
}

function Form({
  target,
  rounds,
  onOpenChange,
  onSaved,
}: {
  target: AddItemTarget;
  rounds: Round[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const kind = target.kind;
  const copy = COPY[kind];
  const topics = useApiResource<CatalogueTopic[]>(
    kind === 'lesson' || kind === 'edit-lesson' ? null : '/preparation/topics',
  );
  const q = target.kind === 'edit-question' ? target.question : null;
  const [roundId, setRoundId] = React.useState('roundId' in target ? (target.roundId ?? '') : '');
  const [text, setText] = React.useState(
    q?.text ?? (target.kind === 'edit-lesson' ? target.lesson.text : ''),
  );
  const [answer, setAnswer] = React.useState(q?.answerNotes ?? '');
  const [solved, setSolved] = React.useState(
    q?.wasSolved === true ? 'yes' : q?.wasSolved === false ? 'no' : '',
  );
  const [topicId, setTopicId] = React.useState(q?.topic?.id ?? '');
  const [severity, setSeverity] = React.useState<WeaknessSeverity>('MODERATE');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const isWeakness = kind === 'weakness';
  const isQuestion = kind === 'question' || kind === 'edit-question';
  const needsRound = !isWeakness && !('roundId' in target && target.roundId);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!text.trim()) {
      setError(
        isWeakness
          ? 'Say what you struggled with.'
          : isQuestion
            ? 'Write the question.'
            : 'Write the lesson.',
      );
      return;
    }
    if (needsRound && !roundId) {
      setError('Choose the round this belongs to.');
      return;
    }
    setPending(true);
    try {
      if (kind === 'question') {
        await apiSend('POST', `/memory/rounds/${roundId}/questions`, {
          text,
          ...(answer.trim() ? { answerNotes: answer } : {}),
          ...(solved ? { wasSolved: solved === 'yes' } : {}),
          ...(topicId ? { topicId } : {}),
        });
      } else if (target.kind === 'edit-question') {
        await apiSend('PATCH', `/memory/questions/${target.question.id}`, {
          text,
          answerNotes: answer.trim() || null,
          wasSolved: solved ? solved === 'yes' : null,
          topicId: topicId || null,
        });
      } else if (kind === 'lesson') {
        await apiSend('POST', `/memory/rounds/${roundId}/lessons`, { text });
      } else if (target.kind === 'edit-lesson') {
        await apiSend('PATCH', `/memory/lessons/${target.lesson.id}`, { text });
      } else {
        await apiSend('POST', '/memory/weaknesses', {
          label: text,
          severity,
          ...(roundId ? { assessmentId: roundId } : {}),
          ...(topicId ? { topicId } : {}),
        });
      }
      toast.success(copy.done);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not save that. Try again.');
    } finally {
      setPending(false);
    }
  }

  const topicSelect = (
    <FormField label="Topic" htmlFor="item-topic" hint="Optional. Links it to your preparation.">
      <select
        id="item-topic"
        value={topicId}
        onChange={(e) => setTopicId(e.target.value)}
        className={selectClass}
      >
        <option value="">No topic</option>
        {(topics.data ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.categoryLabel} · {t.name}
          </option>
        ))}
      </select>
    </FormField>
  );

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={copy.title}
      submitLabel={copy.submit}
      pending={pending}
      error={error}
      onSubmit={(e) => void submit(e)}
    >
      {'roundId' in target && target.roundId ? null : (
        <FormField
          label={isWeakness ? 'From which round?' : 'Which round?'}
          htmlFor="item-round"
          hint={isWeakness ? 'Optional. A weakness can be written down on its own.' : undefined}
        >
          <select
            id="item-round"
            value={roundId}
            onChange={(e) => setRoundId(e.target.value)}
            className={selectClass}
          >
            <option value="">{isWeakness ? 'Not from a particular round' : 'Choose one…'}</option>
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} · {new Date(r.occurredAt).toLocaleDateString()}
              </option>
            ))}
          </select>
        </FormField>
      )}

      {isQuestion ? (
        <FormField label="The question" htmlFor="item-text">
          <Textarea
            id="item-text"
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            className="min-h-20"
            autoFocus
          />
        </FormField>
      ) : isWeakness ? (
        <FormField
          label="What did you struggle with?"
          htmlFor="item-text"
          hint="The same words again later are counted as a repeat."
        >
          <Input
            id="item-text"
            value={text}
            maxLength={160}
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
        </FormField>
      ) : (
        <FormField label="The lesson" htmlFor="item-text">
          <Textarea
            id="item-text"
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            className="min-h-20"
            autoFocus
          />
        </FormField>
      )}

      {isQuestion ? (
        <>
          <FormField
            label="How you answered"
            htmlFor="item-answer"
            hint="Optional. And what you would say now."
          >
            <Textarea
              id="item-answer"
              value={answer}
              maxLength={2000}
              onChange={(e) => setAnswer(e.target.value)}
              className="min-h-20"
            />
          </FormField>
          <FormField label="Did you get it?" htmlFor="item-solved">
            <select
              id="item-solved"
              value={solved}
              onChange={(e) => setSolved(e.target.value)}
              className={selectClass}
            >
              <option value="">Not said</option>
              <option value="yes">Yes, I answered it</option>
              <option value="no">No, I got stuck</option>
            </select>
          </FormField>
          {topicSelect}
        </>
      ) : null}

      {isWeakness ? (
        <>
          <FormField label="How serious is it?" htmlFor="item-severity">
            <select
              id="item-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as WeaknessSeverity)}
              className={selectClass}
            >
              {WEAKNESS_SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_STATUS[s].label}
                </option>
              ))}
            </select>
          </FormField>
          {topicSelect}
        </>
      ) : null}
    </FormDialog>
  );
}
