'use client';

import * as React from 'react';
import Link from 'next/link';
import * as Tabs from '@radix-ui/react-tabs';
import { Undo2 } from 'lucide-react';
import {
  APPLICATION_STAGES,
  CHANNEL_LABELS,
  STAGE_LABELS,
  classifyChange,
  type ApplicationStage,
} from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { AddToCalendarButton } from '@/components/calendar/add-to-calendar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import { Icon } from '@/components/shared/icon';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { EmptyState } from '@/components/shared/empty-state';
import { toast } from '@/components/shared/toaster';
import { FitBadge } from '@/components/fit/fit-badge';
import { ApplicationEmails } from '@/components/inbox/application-emails';
import { ApplicationMemory } from '@/components/memory/application-memory';
import { PlansSection, usePlansFor } from '@/components/preparation/plans-for';
import { toneClasses } from '@/lib/tones';
import type { ApplicationDetail as Detail, ApplicationEventRow } from './types';

const TABS = ['overview', 'timeline', 'emails', 'preparation', 'notes'] as const;

/**
 * Application detail (UI §21): header, stage control, and the tabs Overview,
 * Timeline, Emails, Preparation and Notes.
 */
export function ApplicationDetail({ id }: { id: string }): React.ReactElement {
  const detail = useApiResource<Detail>(`/applications/${id}`);

  return (
    <DataState
      status={detail.status}
      data={detail.data}
      loading={<SkeletonRows rows={5} />}
      empty={{
        iconName: 'Briefcase',
        title: 'That application is not here.',
        description: 'It may have been removed.',
      }}
      error={{ message: detail.error?.message, onRetry: detail.reload }}
    >
      {(app) => <Body app={app} reload={detail.reload} />}
    </DataState>
  );
}

function Body({ app, reload }: { app: Detail; reload: () => void }): React.ReactElement {
  const company = app.opportunity.company;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <CompanyAvatar name={company.name} logoUrl={company.logoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h1>{app.opportunity.title}</h1>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            <Link href={`/companies/${company.id}`} className="hover:text-text hover:underline">
              {company.name}
            </Link>
            {app.opportunity.location ? ` · ${app.opportunity.location}` : ''}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={STAGE_LABELS[app.stage]} />
            <StatusBadge status={CHANNEL_LABELS[app.channel]} />
            {app.opportunity.fitAssessments?.[0] ? (
              <Link
                href={`/companies/${company.id}`}
                title="See why: the evidence and gaps are on the company page"
              >
                <FitBadge
                  score={app.opportunity.fitAssessments[0].score}
                  band={app.opportunity.fitAssessments[0].band}
                />
              </Link>
            ) : null}
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
          <StageControl app={app} onMoved={reload} />
          <AddToCalendarButton target={{ applicationId: app.id }} size="sm" />
        </div>
      </div>

      <Tabs.Root defaultValue="overview">
        <Tabs.List
          aria-label="Application sections"
          className="mb-4 flex gap-1 border-b border-border"
        >
          {TABS.map((tab) => (
            <Tabs.Trigger
              key={tab}
              value={tab}
              className={cn(
                'transition-ui -mb-px border-b-2 border-transparent px-3 py-2 text-[13px] text-text-secondary capitalize',
                'hover:text-text data-[state=active]:border-primary data-[state=active]:font-medium data-[state=active]:text-text',
                'focus-visible:outline-2 focus-visible:outline-ring',
              )}
            >
              {tab}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="overview">
          <Overview app={app} onRecorded={reload} />
        </Tabs.Content>
        <Tabs.Content value="timeline">
          <Timeline events={app.events} />
        </Tabs.Content>
        <Tabs.Content value="emails">
          <ApplicationEmails applicationId={app.id} />
        </Tabs.Content>
        <Tabs.Content value="preparation">
          <ApplicationPreparation applicationId={app.id} stage={app.stage} />
        </Tabs.Content>
        <Tabs.Content value="notes">
          <Notes app={app} onAdded={reload} />
        </Tabs.Content>
      </Tabs.Root>
    </>
  );
}

/**
 * Moves the application. A backward move is a correction (NFR-015), and the
 * control says so *before* it happens: the earlier entry stays in the timeline.
 */
function StageControl({ app, onMoved }: { app: Detail; onMoved: () => void }): React.ReactElement {
  const [target, setTarget] = React.useState<ApplicationStage>(app.stage);
  const [pending, setPending] = React.useState(false);
  const kind = classifyChange(app.stage, target);

  async function move(): Promise<void> {
    setPending(true);
    try {
      await apiSend('POST', `/applications/${app.id}/events`, {
        toStage: target,
        confirmCorrection: kind === 'CORRECTION',
      });
      toast.success(kind === 'CORRECTION' ? 'Correction recorded' : 'Stage updated');
      onMoved();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not move that. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
      <div className="flex items-center gap-2">
        <select
          aria-label="Move to stage"
          value={target}
          onChange={(e) => setTarget(e.target.value as ApplicationStage)}
          className="h-9 rounded-control border border-border bg-surface px-2 text-[13px] text-text"
        >
          {APPLICATION_STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABELS[s].label}
            </option>
          ))}
        </select>
        <Button
          variant="primary"
          size="sm"
          disabled={kind === 'NONE' || pending}
          onClick={() => void move()}
        >
          {pending ? 'Moving...' : kind === 'CORRECTION' ? 'Record correction' : 'Move'}
        </Button>
      </div>
      {kind === 'CORRECTION' ? (
        <p className="max-w-xs text-xs leading-relaxed text-text-secondary sm:text-right">
          That moves it backwards, so it is recorded as a correction. The earlier entry stays in the
          timeline.
        </p>
      ) : null}
    </div>
  );
}

function Overview({
  app,
  onRecorded,
}: {
  app: Detail;
  onRecorded: () => void;
}): React.ReactElement {
  const rows: [string, string][] = [
    ['Role type', app.opportunity.type.toLowerCase().replace(/_/g, ' ')],
    ['Channel', CHANNEL_LABELS[app.channel].label],
    ['Applied', app.appliedAt ? formatDateTime(new Date(app.appliedAt)) : 'Not yet'],
    ['Last activity', formatDateTime(new Date(app.lastActivityAt))],
  ];
  return (
    <div className="flex flex-col gap-4">
      <Section title="Overview" iconName="Info">
        {rows.map(([k, v]) => (
          <SectionRow key={k}>
            <span className="w-32 text-xs text-text-muted">{k}</span>
            <span className="text-[13px] text-text capitalize">{v}</span>
          </SectionRow>
        ))}
      </Section>
      <ApplicationMemory applicationId={app.id} onRecorded={onRecorded} />
    </div>
  );
}

/**
 * The timeline (UI §21, NFR-015). Newest first. A correction is marked as one,
 * and the entry it supersedes stays visible but dimmed and labelled — history is
 * shown, never hidden.
 */
function Timeline({ events }: { events: ApplicationEventRow[] }): React.ReactElement {
  const superseded = new Set(events.map((e) => e.correctsEventId).filter(Boolean));

  return (
    <Section title="Timeline" iconName="Clock" meta={String(events.length)}>
      <ol className="px-4 py-3">
        {events.map((event, index) => {
          const stage = event.toStage ? STAGE_LABELS[event.toStage] : null;
          const isCorrection = event.type === 'STAGE_CORRECTED';
          const isSuperseded = superseded.has(event.id);
          const tone = toneClasses(isCorrection ? 'warning' : (stage?.tone ?? 'neutral'));
          return (
            <li
              key={event.id}
              className={cn('relative flex gap-3 pb-4 last:pb-0', isSuperseded && 'opacity-60')}
            >
              {index < events.length - 1 ? (
                <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-px bg-border" />
              ) : null}
              <span
                className={cn(
                  'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-border',
                  tone.text,
                )}
              >
                {isCorrection ? (
                  <Undo2 className="size-3.5" aria-hidden />
                ) : (
                  <Icon
                    name={
                      event.type === 'ASSESSMENT_RECORDED'
                        ? 'ClipboardList'
                        : (stage?.icon ?? 'Circle')
                    }
                    className="size-3.5"
                  />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-text">
                  {event.summary}
                  {isCorrection ? (
                    <span className="ml-1.5 text-xs font-medium text-tone-warning">Correction</span>
                  ) : null}
                  {isSuperseded ? (
                    <span className="ml-1.5 text-xs text-text-muted">
                      · superseded by a correction
                    </span>
                  ) : null}
                </p>
                <p className="tabular text-[11px] text-text-muted">
                  {formatDateTime(new Date(event.occurredAt))}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

function Notes({ app, onAdded }: { app: Detail; onAdded: () => void }): React.ReactElement {
  const [body, setBody] = React.useState('');
  const [pending, setPending] = React.useState(false);

  async function add(): Promise<void> {
    setPending(true);
    try {
      await apiSend('POST', `/applications/${app.id}/notes`, { body });
      setBody('');
      onAdded();
    } catch {
      toast.error('Could not save that note. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Section title="Notes" iconName="FileText" meta={String(app.applicationNotes.length)}>
      <div className="flex flex-col gap-2 border-b border-border p-4">
        <label htmlFor="note" className="sr-only">
          Add a note
        </label>
        <Textarea
          id="note"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Recruiter said they would get back by Friday..."
        />
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="primary"
            disabled={!body.trim() || pending}
            onClick={() => void add()}
          >
            {pending ? 'Saving...' : 'Add note'}
          </Button>
        </div>
      </div>
      {app.applicationNotes.length === 0 ? (
        <EmptyState
          iconName="FileText"
          title="No notes yet."
          description="Jot down what a recruiter said, or what to ask next."
        />
      ) : (
        app.applicationNotes.map((n) => (
          <SectionRow key={n.id} className="flex-col items-start gap-0.5">
            <p className="text-[13px] whitespace-pre-wrap text-text">{n.body}</p>
            <p className="tabular text-[11px] text-text-muted">
              {formatDateTime(new Date(n.createdAt))}
            </p>
          </SectionRow>
        ))
      )}
    </Section>
  );
}

/** The Preparation tab (UI 21): the plans for this application, with a bar per kind of topic. */
function ApplicationPreparation({
  applicationId,
  stage,
}: {
  applicationId: string;
  stage: ApplicationStage;
}): React.ReactElement {
  const link = { applicationId, stage };
  const plans = usePlansFor(link);
  return <PlansSection link={link} plans={plans} />;
}
