'use client';

import * as React from 'react';
import Link from 'next/link';
import { Lightbulb, Pencil, Plus, Trash2, X } from 'lucide-react';
import { SEVERITY_STATUS } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { CONFIDENCE_STATUS, ROUND_OUTCOME_STATUS } from './status';
import type { AddItemTarget } from './add-item-dialog';
import type { Round } from './types';

/**
 * One round, as UI 27 draws it: what was asked, what the student struggled with, and what it
 * taught. Everything on it can be added to, edited and taken off in place, so recording how a
 * round went is two clicks from the page (NFR-011). The card shows the student's own account and
 * nothing else: no suggestions, no model output.
 */
export function RoundCard({
  round,
  onAdd,
  onEdit,
  onChanged,
}: {
  round: Round;
  onAdd: (target: AddItemTarget) => void;
  onEdit: () => void;
  onChanged: () => void;
}): React.ReactElement {
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function run(work: () => Promise<unknown>, fallback: string): Promise<void> {
    setBusy(true);
    try {
      await work();
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const meta = [
    formatDate(new Date(round.occurredAt)),
    round.platform,
    round.durationMinutes ? formatDuration(round.durationMinutes) : null,
  ].filter(Boolean);

  return (
    <article
      aria-labelledby={`round-${round.id}`}
      className="rounded-card border border-border bg-surface"
    >
      <header className="flex items-start gap-3 border-b border-border px-4 py-3">
        <CompanyAvatar name={round.company.name} logoUrl={round.company.logoUrl} />
        <div className="min-w-0 flex-1">
          <h3 id={`round-${round.id}`} className="truncate text-[13px] font-semibold text-text">
            {round.title}
            {round.isDemo ? (
              <Badge appearance="outline" className="ml-2">
                Demo
              </Badge>
            ) : null}
          </h3>
          <p className="truncate text-xs text-text-secondary">
            <Link href={`/applications/${round.application.id}`} className="hover:underline">
              {round.application.title}
            </Link>
            {' · '}
            {meta.join(' · ')}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={ROUND_OUTCOME_STATUS[round.outcome]} />
            {round.confidence ? <StatusBadge status={CONFIDENCE_STATUS[round.confidence]} /> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button size="icon" variant="ghost" onClick={onEdit} aria-label={`Edit ${round.title}`}>
            <Pencil className="size-3.5" aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setConfirming(true)}
            aria-label={`Delete ${round.title}`}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </Button>
        </div>
      </header>

      {confirming ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 border-b border-border bg-tone-danger-surface px-4 py-2.5 text-xs text-text"
        >
          <p className="min-w-0 flex-1">
            Delete this round? Its questions and lessons go. Weaknesses stay, and your application
            history keeps a line saying it was removed.
          </p>
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await apiSend('DELETE', `/memory/rounds/${round.id}`);
                toast.success('Round deleted');
              }, 'Could not delete that. Try again.')
            }
          >
            Yes, delete it
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 px-4 py-3.5">
        <Block title="Questions">
          {round.questions.length === 0 ? (
            <Muted>None recorded.</Muted>
          ) : (
            <ul className="flex flex-col gap-2">
              {round.questions.map((q) => (
                <li key={q.id} className="group flex items-start gap-2 text-[13px] text-text">
                  <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-text-muted" />
                  <div className="min-w-0 flex-1">
                    <p>
                      {q.text}
                      {q.wasSolved !== null ? (
                        <span className="ml-2 text-xs text-text-secondary">
                          {q.wasSolved ? '· I answered it' : '· I got stuck'}
                        </span>
                      ) : null}
                    </p>
                    {q.answerNotes ? (
                      <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                        {q.answerNotes}
                      </p>
                    ) : null}
                    {q.topic ? <p className="text-[11px] text-text-muted">{q.topic.name}</p> : null}
                  </div>
                  <RowActions
                    label={q.text}
                    busy={busy}
                    onEdit={() => onAdd({ kind: 'edit-question', question: q, roundId: round.id })}
                    onRemove={() =>
                      void run(
                        () => apiSend('DELETE', `/memory/questions/${q.id}`),
                        'Could not remove that.',
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </Block>

        <Block title="I struggled with">
          {round.weaknesses.length === 0 ? (
            <Muted>Nothing noted.</Muted>
          ) : (
            <ul className="flex flex-col gap-2">
              {round.weaknesses.map((w) => (
                <li key={w.id} className="group flex items-center gap-2 text-[13px] text-text">
                  <span className="min-w-0 flex-1">
                    {w.label}
                    {w.repeated ? (
                      <span className="ml-2 text-xs font-medium text-text-secondary">
                        · came up {w.occurrences} times
                      </span>
                    ) : null}
                  </span>
                  <StatusBadge status={SEVERITY_STATUS[w.severity]} />
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Take “${w.label}” off this round`}
                    onClick={() =>
                      void run(
                        () => apiSend('DELETE', `/memory/rounds/${round.id}/weaknesses/${w.id}`),
                        'Could not remove that.',
                      )
                    }
                    className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100"
                  >
                    <X className="size-3.5" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {round.mistakes ? (
            <p className="mt-2 text-xs leading-relaxed text-text-secondary">
              <span className="font-medium text-text">What went wrong: </span>
              {round.mistakes}
            </p>
          ) : null}
        </Block>

        <Block title="Lesson">
          {round.lessons.length === 0 ? (
            <Muted>No lesson yet.</Muted>
          ) : (
            <ul className="flex flex-col gap-2">
              {round.lessons.map((l) => (
                <li key={l.id} className="group flex items-start gap-2 text-[13px] text-text">
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-text-muted" aria-hidden />
                  <p className="min-w-0 flex-1">{l.text}</p>
                  <RowActions
                    label={l.text}
                    busy={busy}
                    onEdit={() => onAdd({ kind: 'edit-lesson', lesson: l, roundId: round.id })}
                    onRemove={() =>
                      void run(
                        () => apiSend('DELETE', `/memory/lessons/${l.id}`),
                        'Could not remove that.',
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </Block>

        {round.notes ? (
          <p className="text-xs leading-relaxed text-text-secondary">{round.notes}</p>
        ) : null}
      </div>

      <footer className="flex flex-wrap gap-1.5 border-t border-border px-4 py-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onAdd({ kind: 'question', roundId: round.id })}
        >
          <Plus className="size-3.5" aria-hidden />
          Add question
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onAdd({ kind: 'lesson', roundId: round.id })}
        >
          <Plus className="size-3.5" aria-hidden />
          Add lesson
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onAdd({ kind: 'weakness', roundId: round.id })}
        >
          <Plus className="size-3.5" aria-hidden />
          Add weakness
        </Button>
      </footer>
    </article>
  );
}

function Block({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="eyebrow">{title}</h4>
      {children}
    </section>
  );
}

const Muted = ({ children }: { children: React.ReactNode }): React.ReactElement => (
  <p className="text-xs text-text-muted">{children}</p>
);

function RowActions({
  label,
  busy,
  onEdit,
  onRemove,
}: {
  label: string;
  busy: boolean;
  onEdit: () => void;
  onRemove: () => void;
}): React.ReactElement {
  const short = label.length > 40 ? `${label.slice(0, 40)}…` : label;
  return (
    <span className="flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
      <Button size="icon" variant="ghost" aria-label={`Edit “${short}”`} onClick={onEdit}>
        <Pencil className="size-3.5" aria-hidden />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        aria-label={`Remove “${short}”`}
        disabled={busy}
        onClick={onRemove}
      >
        <X className="size-3.5" aria-hidden />
      </Button>
    </span>
  );
}
