'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Clock, Plus, Settings2 } from 'lucide-react';
import { TOPIC_CATEGORY_LABELS, TOPIC_CATEGORIES } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDate, formatDuration } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { AiMark, AiSurface } from '@/components/ai/ai-mark';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { Metric } from '@/components/shared/metric';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { Checklist } from './checklist';
import { LogStudyDialog, PlanSettingsDialog, TopicDialog } from './plan-dialogs';
import { TopicBar } from './topic-bar';
import {
  CONFIDENCE_LABELS,
  STATUS_LABELS,
  type CatalogueTopic,
  type PlanAdaptation,
  type PlanDetail as Detail,
  type PlanTopic,
} from './types';

/**
 * One preparation plan (FR-060, FR-061): its topics with how far along each is, where study
 * time is logged, the checklist, and recent sessions. A topic’s bar is the time logged on it
 * since the plan began, out of its target, so it moves when time is logged here, when a
 * preparation task is finished on the board, or when time is logged against the topic there.
 */
export function PlanDetail({ id }: { id: string }): React.ReactElement {
  const plan = useApiResource<Detail>(`/preparation/plans/${id}`);

  return (
    <>
      <Link
        href="/preparation"
        className="mb-3 inline-flex items-center gap-1.5 text-xs text-text-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Preparation
      </Link>
      <DataState
        status={plan.error?.status === 404 ? 'success' : plan.status}
        data={plan.error?.status === 404 ? null : plan.data}
        loading={<SkeletonRows rows={6} withAvatar={false} />}
        empty={{
          iconName: 'BookOpen',
          title: 'That plan is not here.',
          description: 'It may have been deleted.',
          action: { label: 'Back to Preparation', href: '/preparation' },
        }}
        error={{ message: plan.error?.message, onRetry: plan.reload }}
      >
        {(data) => <Body plan={data} reload={plan.reload} />}
      </DataState>
    </>
  );
}

function Body({ plan, reload }: { plan: Detail; reload: () => void }): React.ReactElement {
  const [logging, setLogging] = React.useState<PlanTopic | null>(null);
  const [editing, setEditing] = React.useState<PlanTopic | null>(null);
  const [settings, setSettings] = React.useState(false);

  const logged = plan.topics.reduce((s, t) => s + t.loggedMinutes, 0);
  const target = plan.topics.reduce((s, t) => s + t.targetMinutes, 0);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1>{plan.title}</h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-text-secondary">
            {plan.company ? (
              <Link
                href={`/companies/${plan.company.id}`}
                className="hover:text-text hover:underline"
              >
                {plan.company.name}
              </Link>
            ) : null}
            {plan.application ? (
              <>
                <span aria-hidden>·</span>
                <Link
                  href={`/applications/${plan.application.id}`}
                  className="hover:text-text hover:underline"
                >
                  {plan.application.title}
                </Link>
              </>
            ) : null}
            {plan.targetDate ? (
              <>
                {plan.company ? <span aria-hidden>·</span> : null}
                <span>Ready by {formatDate(new Date(plan.targetDate))}</span>
              </>
            ) : null}
            {!plan.company && !plan.targetDate ? <span>Not tied to a company</span> : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge
            status={{
              label: STATUS_LABELS[plan.status],
              icon:
                plan.status === 'ACTIVE'
                  ? 'CircleDot'
                  : plan.status === 'COMPLETED'
                    ? 'CheckCircle2'
                    : 'Minus',
              tone:
                plan.status === 'ACTIVE'
                  ? 'info'
                  : plan.status === 'COMPLETED'
                    ? 'success'
                    : 'neutral',
            }}
          />
          <Button size="sm" variant="secondary" onClick={() => setSettings(true)}>
            <Settings2 className="size-3.5" aria-hidden />
            Plan settings
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {plan.isAiSuggested ? (
            <AiSurface label="Shaped by what you recorded">
              <p className="text-xs leading-relaxed text-text-secondary">
                Topics your recorded weaknesses are about have more time asked of them, and say
                which weakness it is. It is a starting point: change a target, remove a topic, or
                delete the plan.
              </p>
            </AiSurface>
          ) : null}

          <Section title="Topics" iconName="BookOpen" meta={String(plan.topics.length)}>
            {plan.topics.length === 0 ? (
              <SectionRow>
                <p className="text-xs leading-relaxed text-text-secondary">
                  This plan has no topics. Add the ones you need below.
                </p>
              </SectionRow>
            ) : (
              TOPIC_CATEGORIES.map((category) => {
                const rows = plan.topics.filter((t) => t.category === category);
                if (rows.length === 0) return null;
                const bar = plan.categories.find((c) => c.category === category);
                return (
                  <div key={category} className="border-b border-border-subtle last:border-b-0">
                    <div className="flex items-center justify-between gap-2 bg-surface-2/50 px-4 py-1.5">
                      <h3 className="eyebrow">{TOPIC_CATEGORY_LABELS[category]}</h3>
                      <span className="tabular text-[11px] text-text-muted">
                        {bar?.progress ?? 0}%
                      </span>
                    </div>
                    {rows.map((t) => (
                      <TopicRow
                        key={t.progressId}
                        topic={t}
                        onLog={() => setLogging(t)}
                        onEdit={() => setEditing(t)}
                      />
                    ))}
                  </div>
                );
              })
            )}
            <AddTopic planId={plan.id} have={plan.topics.map((t) => t.topicId)} onAdded={reload} />
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <FromWeaknesses planId={plan.id} items={plan.adaptation} onAdded={reload} />

          <Section title="Progress" iconName="Target">
            <div className="grid grid-cols-2 gap-4 p-4">
              <Metric label="Ready" value={plan.progress} unit="%" size="lg" />
              <Metric
                label="Studied"
                value={formatDuration(logged)}
                hint={`of ${formatDuration(target)} asked`}
              />
            </div>
            <p className="border-t border-border-subtle px-4 py-2.5 text-[11px] leading-relaxed text-text-muted">
              Counted from study time logged since this plan began. Finishing a preparation task on
              the board counts too.
            </p>
          </Section>

          <Section
            title="Checklist"
            iconName="CheckSquare"
            meta={`${plan.checklist.filter((c) => c.isDone).length}/${plan.checklist.length}`}
          >
            <Checklist planId={plan.id} items={plan.checklist} onChanged={reload} />
          </Section>

          <Section title="Recent study" iconName="Clock">
            {plan.recentSessions.length === 0 ? (
              <SectionRow>
                <p className="text-xs leading-relaxed text-text-secondary">
                  Nothing logged yet. Use “Log time” on a topic after you study.
                </p>
              </SectionRow>
            ) : (
              plan.recentSessions.map((s) => (
                <SectionRow key={s.id}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-text">{s.topic ?? 'A topic'}</p>
                    <p className="truncate text-xs text-text-secondary">
                      {formatDate(new Date(s.at))}
                      {s.notes ? ` · ${s.notes}` : ''}
                    </p>
                  </div>
                  <span className="tabular text-xs font-medium text-text">
                    {formatDuration(s.minutes)}
                  </span>
                </SectionRow>
              ))
            )}
          </Section>
        </div>
      </div>

      <LogStudyDialog
        planId={plan.id}
        topic={logging}
        onOpenChange={(o) => !o && setLogging(null)}
        onSaved={reload}
      />
      <TopicDialog topic={editing} onOpenChange={(o) => !o && setEditing(null)} onSaved={reload} />
      <PlanSettingsDialog plan={plan} open={settings} onOpenChange={setSettings} onSaved={reload} />
    </>
  );
}

function TopicRow({
  topic,
  onLog,
  onEdit,
}: {
  topic: PlanTopic;
  onLog: () => void;
  onEdit: () => void;
}): React.ReactElement {
  return (
    <SectionRow className="flex-wrap gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <TopicBar
          label={topic.name}
          progress={topic.progress}
          loggedMinutes={topic.loggedMinutes}
          targetMinutes={topic.targetMinutes}
          trailing={
            topic.confidence ? (
              <span>Feeling: {CONFIDENCE_LABELS[topic.confidence].toLowerCase()}</span>
            ) : null
          }
        />
        {topic.because && topic.because.length > 0 ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs leading-relaxed text-text-secondary">
            <AiMark label="Because" size="xs" />
            {topic.because
              .map(
                (b) =>
                  `“${b.label}” came up in ${b.occurrences} round${b.occurrences === 1 ? '' : 's'}`,
              )
              .join('; ')}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          onClick={onLog}
          aria-label={`Log time on ${topic.name}`}
        >
          <Clock className="size-3.5" aria-hidden />
          Log time
        </Button>
        <Button size="sm" variant="ghost" onClick={onEdit} aria-label={`Adjust ${topic.name}`}>
          Adjust
        </Button>
      </div>
    </SectionRow>
  );
}

function AddTopic({
  planId,
  have,
  onAdded,
}: {
  planId: string;
  have: string[];
  onAdded: () => void;
}): React.ReactElement {
  const catalogue = useApiResource<CatalogueTopic[]>('/preparation/topics');
  const [choice, setChoice] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const available = (catalogue.data ?? []).filter((t) => !have.includes(t.id));

  async function add(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!choice) return;
    setBusy(true);
    try {
      await apiSend('POST', `/preparation/plans/${planId}/topics`, { topicId: choice });
      setChoice('');
      onAdded();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not add that topic.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void add(e)}
      className="flex items-center gap-2 border-t border-border px-4 py-2.5"
    >
      <label htmlFor="add-topic" className="sr-only">
        Add a topic
      </label>
      <select
        id="add-topic"
        value={choice}
        onChange={(e) => setChoice(e.target.value)}
        disabled={catalogue.status !== 'success' || available.length === 0}
        className="h-9 min-w-0 flex-1 rounded-control border border-border bg-surface px-2 text-[13px] text-text"
      >
        <option value="">
          {available.length === 0 && catalogue.status === 'success'
            ? 'Every topic is already in this plan'
            : 'Add a topic…'}
        </option>
        {TOPIC_CATEGORIES.map((category) => {
          const rows = available.filter((t) => t.category === category);
          return rows.length === 0 ? null : (
            <optgroup key={category} label={TOPIC_CATEGORY_LABELS[category]}>
              {rows.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        aria-label="Add topic"
        disabled={!choice || busy}
      >
        <Plus className="size-3.5" aria-hidden />
        Add
      </Button>
    </form>
  );
}

/**
 * What the student's weaknesses are about that this plan does not have (FR-064). Each can be
 * added, with its raised target, or left: nothing is added without being taken (FR-065).
 */
function FromWeaknesses({
  planId,
  items,
  onAdded,
}: {
  planId: string;
  items: PlanAdaptation[];
  onAdded: () => void;
}): React.ReactElement | null {
  const [busy, setBusy] = React.useState<string | null>(null);
  if (items.length === 0) return null;

  async function add(topicId: string): Promise<void> {
    setBusy(topicId);
    try {
      await apiSend('POST', `/preparation/plans/${planId}/adopt`, { topicIds: [topicId] });
      onAdded();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not add that topic.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="From your weaknesses">
      <AiSurface label="From your weaknesses" meta="Not in this plan yet">
        <ul className="flex flex-col divide-y divide-tone-ai/10">
          {items.map((i) => (
            <li key={i.topicId} className="flex items-start gap-2 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-text">
                  {i.name}
                  <span className="ml-1.5 text-xs font-normal text-text-muted">
                    {i.categoryLabel}
                  </span>
                </p>
                <p className="text-xs leading-relaxed text-text-secondary">
                  {i.because
                    .map(
                      (b) =>
                        `“${b.label}” came up in ${b.occurrences} round${b.occurrences === 1 ? '' : 's'}`,
                    )
                    .join('; ')}
                  . {formatDuration(i.targetMinutes)} suggested.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy === i.topicId}
                aria-label={`Add ${i.name} to this plan`}
                onClick={() => void add(i.topicId)}
              >
                <Plus className="size-3.5" aria-hidden />
                Add
              </Button>
            </li>
          ))}
        </ul>
      </AiSurface>
    </section>
  );
}
