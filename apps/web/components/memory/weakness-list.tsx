'use client';

import * as React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { SEVERITY_STATUS, WEAKNESS_SEVERITIES, type WeaknessSeverity } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Section, SectionRow } from '@/components/layout/section';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import type { Weakness } from './types';

/**
 * Weaknesses across every round (FR-063): the ones that keep coming back first, then the most
 * serious. Each says how many rounds it came up in, and which, so a pattern can be checked
 * rather than taken on trust. Resolving one is the student's call; if it comes up again it
 * is reopened.
 */
export function WeaknessList({
  weaknesses,
  onAdd,
  onChanged,
}: {
  weaknesses: Weakness[];
  onAdd: () => void;
  onChanged: () => void;
}): React.ReactElement {
  const open = weaknesses.filter((w) => !w.resolvedAt);
  const resolved = weaknesses.filter((w) => w.resolvedAt);

  return (
    <Section
      title="Weaknesses"
      iconName="Flame"
      meta={open.length > 0 ? String(open.length) : undefined}
      action={
        <Button size="sm" variant="ghost" onClick={onAdd}>
          Add weakness
        </Button>
      }
    >
      {weaknesses.length === 0 ? (
        <SectionRow>
          <p className="text-xs leading-relaxed text-text-secondary">
            Nothing noted yet. When you write down what you struggled with, the same thing coming
            back is counted here, so a pattern shows up as one.
          </p>
        </SectionRow>
      ) : (
        <>
          {open.map((w) => (
            <WeaknessRow key={w.id} weakness={w} onChanged={onChanged} />
          ))}
          {resolved.length > 0 ? (
            <>
              <p className="eyebrow border-b border-border-subtle bg-surface-2/50 px-4 py-1.5">
                Resolved
              </p>
              {resolved.map((w) => (
                <WeaknessRow key={w.id} weakness={w} onChanged={onChanged} />
              ))}
            </>
          ) : null}
        </>
      )}
    </Section>
  );
}

function WeaknessRow({
  weakness: w,
  onChanged,
}: {
  weakness: Weakness;
  onChanged: () => void;
}): React.ReactElement {
  const [busy, setBusy] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);

  async function run(work: () => Promise<unknown>, fallback: string): Promise<void> {
    setBusy(true);
    try {
      await work();
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : fallback);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const patch = (body: object): Promise<void> =>
    run(() => apiSend('PATCH', `/memory/weaknesses/${w.id}`, body), 'Could not save that.');
  const live = w.evidence.filter((e) => !e.roundDeleted);
  const gone = w.evidence.length - live.length;

  return (
    <SectionRow className="flex-col items-stretch gap-1.5 py-3">
      <div className="flex items-start gap-2">
        <p
          className={
            w.resolvedAt
              ? 'min-w-0 flex-1 text-[13px] text-text-muted line-through'
              : 'min-w-0 flex-1 text-[13px] font-medium text-text'
          }
        >
          {w.label}
        </p>
        <StatusBadge status={SEVERITY_STATUS[w.severity]} />
      </div>
      <p className="text-xs text-text-secondary">
        {w.occurrences === 0
          ? 'From a round you have since deleted'
          : w.repeated
            ? `Repeated: came up in ${w.occurrences} rounds`
            : 'Came up once'}
        {' · last '}
        {formatDate(new Date(w.lastSeenAt))}
        {w.topic ? ` · ${w.topic.name}` : ''}
      </p>

      {w.evidence.length > 0 ? (
        <details className="text-xs text-text-secondary">
          <summary className="w-fit cursor-pointer rounded-control hover:text-text focus-visible:outline-2 focus-visible:outline-ring">
            Where it came up
          </summary>
          <ul className="mt-1 flex flex-col gap-0.5 pl-3">
            {live.map((e, i) => (
              <li key={`${e.assessmentId ?? 'direct'}-${i}`}>
                {e.round} · {formatDate(new Date(e.at))}
              </li>
            ))}
            {gone > 0 ? (
              <li className="text-text-muted">
                {gone} deleted round{gone === 1 ? '' : 's'}, no longer counted
              </li>
            ) : null}
          </ul>
        </details>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {w.resolvedAt ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void patch({ resolved: false })}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Reopen
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void patch({ resolved: true })}
          >
            Mark resolved
          </Button>
        )}
        <label className="sr-only" htmlFor={`severity-${w.id}`}>
          Severity of {w.label}
        </label>
        <select
          id={`severity-${w.id}`}
          value={w.severity}
          disabled={busy}
          onChange={(e) => void patch({ severity: e.target.value as WeaknessSeverity })}
          className="h-8 rounded-control border border-border bg-surface px-2 text-xs text-text"
        >
          {WEAKNESS_SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {SEVERITY_STATUS[s].label}
            </option>
          ))}
        </select>
        {confirming ? (
          <>
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await apiSend('DELETE', `/memory/weaknesses/${w.id}`);
                  toast.success('Weakness deleted');
                }, 'Could not delete that.')
              }
            >
              Yes, delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Keep
            </Button>
          </>
        ) : (
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Delete “${w.label}”`}
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
    </SectionRow>
  );
}
