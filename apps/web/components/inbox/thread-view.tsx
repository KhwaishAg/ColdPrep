'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, CircleAlert, MinusCircle } from 'lucide-react';
import {
  STAGE_LABELS,
  confidenceBand,
  type ApplicationStage,
  type ConfirmSuggestionInput,
} from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { AiMark } from '@/components/ai/ai-mark';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { StopContact } from '@/components/follow-ups/stop-contact';
import { NEEDS_DECISION, REPLY_STATUS, type SuggestionDetail, type ThreadDetail } from './types';

const selectClass =
  'h-10 w-full rounded-control border border-border bg-surface px-3 text-[13px] text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/** The stages a reply can move an application to, in the order a placement goes. */
const CHOICES: ApplicationStage[] = [
  'ACKNOWLEDGED',
  'OA_PPT',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'OFFER',
  'REJECTED',
];

/**
 * One conversation and what ColdPrep thinks of the newest reply (UI 22): the thread on the
 * left, and on the right the application it belongs to and a suggestion to Confirm or Ignore.
 * What the senders wrote is shown as plain text, never as markup, and is never acted on.
 */
export function ThreadView({ id }: { id: string }): React.ReactElement {
  const thread = useApiResource<ThreadDetail>(`/inbox/messages/${id}`);
  return (
    <>
      <Link
        href="/inbox"
        className="mb-2 inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Placement Inbox
      </Link>
      <DataState
        status={thread.status}
        data={thread.data}
        loading={<SkeletonRows rows={5} />}
        empty={{
          iconName: 'Inbox',
          title: 'That message is not here.',
          description: 'It may have been deleted from ColdPrep.',
          action: { label: 'Back to the inbox', href: '/inbox' },
        }}
        error={{ message: thread.error?.message, onRetry: thread.reload }}
      >
        {(t) => (
          <>
            <h1 className="mb-4">{t.subject || 'No subject'}</h1>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <Conversation thread={t} />
              <div className="flex flex-col gap-4">
                <ApplicationCard thread={t} />
                <SuggestionPanel thread={t} reload={thread.reload} />
                <SenderControl thread={t} />
              </div>
            </div>
          </>
        )}
      </DataState>
    </>
  );
}

function Conversation({ thread }: { thread: ThreadDetail }): React.ReactElement {
  return (
    <Section title="Conversation" iconName="Mail" meta={String(thread.messages.length)}>
      {thread.messages.map((m) => {
        const mine = m.direction === 'OUTBOUND';
        return (
          <SectionRow key={m.id} className="flex-col items-stretch gap-1.5 py-3.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[13px] font-medium text-text">
                {mine ? 'You' : (m.fromName ?? m.fromEmail)}
              </span>
              <span className="text-xs text-text-muted">
                {mine ? `to ${m.toEmails.join(', ')}` : m.fromEmail}
              </span>
              {m.isDemo ? <span className="text-[11px] text-text-muted">Demo</span> : null}
              <span className="tabular ml-auto text-xs text-text-muted">
                {formatDateTime(new Date(m.sentAt))}
              </span>
            </div>
            <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap text-text">
              {m.bodyText?.trim() || 'No text in this message.'}
            </p>
          </SectionRow>
        );
      })}
    </Section>
  );
}

/** Stop contacting whoever wrote the newest reply (SRS 7), whatever the suggestion says. */
function SenderControl({ thread }: { thread: ThreadDetail }): React.ReactElement | null {
  const latest = [...thread.messages].reverse().find((m) => m.direction === 'INBOUND');
  const [stopped, setStopped] = React.useState(false);
  if (!latest) return null;
  return (
    <StopContact
      email={latest.fromEmail}
      name={latest.fromName ?? latest.fromEmail}
      stopped={stopped}
      onChanged={() => setStopped(true)}
    />
  );
}

function ApplicationCard({ thread }: { thread: ThreadDetail }): React.ReactElement {
  const app = thread.application;
  return (
    <Section title="Application" iconName="Briefcase">
      <div className="flex flex-col gap-1.5 px-4 py-3.5">
        {app ? (
          <>
            <Link
              href={`/applications/${app.id}`}
              className="text-[13px] font-medium text-text hover:underline"
            >
              {thread.company?.name ? `${thread.company.name} — ` : ''}
              {app.title}
            </Link>
            <StatusBadge status={STAGE_LABELS[app.stage]} />
          </>
        ) : (
          <p className="text-xs leading-relaxed text-text-secondary">
            {thread.company
              ? `This is from ${thread.company.name}, but it is not tied to one application yet.`
              : 'This is not tied to a company or an application.'}
          </p>
        )}
      </div>
    </Section>
  );
}

function SuggestionPanel({
  thread,
  reload,
}: {
  thread: ThreadDetail;
  reload: () => void;
}): React.ReactElement {
  const s = thread.suggestion;
  if (!s) {
    return (
      <Section title="Suggested status" iconName="Sparkles">
        <p className="px-4 py-3.5 text-xs leading-relaxed text-text-secondary">
          ColdPrep has nothing to suggest for this conversation.
        </p>
      </Section>
    );
  }
  return (
    <Section title="Suggested status" iconName="Sparkles">
      <Suggestion key={s.id} s={s} thread={thread} reload={reload} />
    </Section>
  );
}

function Suggestion({
  s,
  thread,
  reload,
}: {
  s: SuggestionDetail;
  thread: ThreadDetail;
  reload: () => void;
}): React.ReactElement {
  const pending = s.status === 'PENDING';
  const hasApplication = Boolean(thread.application);
  const [applicationId, setApplicationId] = React.useState('');
  const canMove = hasApplication || applicationId !== '';
  // Nothing is chosen for an unclear one; a clear one starts at what was suggested.
  const [choice, setChoice] = React.useState<string>(
    s.ambiguous ? '' : (s.suggestedStage ?? 'RECORD'),
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const usedModel = s.modelVersion !== null && s.modelVersion !== 'rules@1';

  async function confirm(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const body: ConfirmSuggestionInput = {
        ...(choice === 'RECORD' ? { recordOnly: true } : { stage: choice as ApplicationStage }),
        ...(!hasApplication && applicationId ? { applicationId } : {}),
      };
      const result = await apiSend<{ moved: ApplicationStage | null; stageNote: string | null }>(
        'POST',
        `/inbox/suggestions/${s.id}/confirm`,
        body,
      );
      toast.success(
        result.moved
          ? `Moved to ${STAGE_LABELS[result.moved].label.toLowerCase()}`
          : (result.stageNote ?? 'Recorded as a reply'),
      );
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function ignore(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await apiSend('POST', `/inbox/suggestions/${s.id}/ignore`);
      toast.message('Ignored. Nothing was changed.');
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge
          status={pending && s.ambiguous ? NEEDS_DECISION : REPLY_STATUS[s.classification]}
        />
        <span className="text-xs text-text-secondary" title={`${Math.round(s.confidence * 100)}%`}>
          Confidence: {confidenceBand(s.confidence)}
        </span>
      </div>

      {s.rationale ? <p className="text-[13px] leading-relaxed text-text">{s.rationale}</p> : null}
      {s.evidence ? (
        <p className="border-l-2 border-border pl-2.5 text-xs leading-relaxed text-text-secondary italic">
          “{s.evidence}”
        </p>
      ) : null}
      {usedModel ? (
        <AiMark label="AI-assisted reading" size="xs" />
      ) : (
        <p className="text-[11px] text-text-muted">Read by plain rules, with no AI.</p>
      )}

      {pending ? (
        <>
          {!hasApplication ? (
            <label className="flex flex-col gap-1.5 text-xs font-medium text-text">
              Which application is this about?
              <select
                className={selectClass}
                value={applicationId}
                onChange={(e) => setApplicationId(e.target.value)}
              >
                <option value="">Not sure yet</option>
                {thread.candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="flex flex-col gap-1.5 text-xs font-medium text-text">
            {s.ambiguous ? 'What is this?' : 'What should happen to the application?'}
            <select
              className={selectClass}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
            >
              {s.ambiguous ? <option value="">Choose one...</option> : null}
              <option value="RECORD">Only record the reply, change nothing else</option>
              {canMove
                ? CHOICES.map((stage) => (
                    <option key={stage} value={stage}>
                      Move to {STAGE_LABELS[stage].label.toLowerCase()}
                    </option>
                  ))
                : null}
            </select>
          </label>
          {!canMove && s.suggestedStage ? (
            <p className="text-[11px] leading-relaxed text-text-muted">
              Pick an application above to move its stage.
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="flex items-start gap-1.5 text-xs text-tone-danger">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={busy || choice === ''}
              onClick={() => void confirm()}
            >
              Confirm
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void ignore()}>
              Ignore
            </Button>
          </div>
        </>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-text-secondary">
          {s.status === 'CONFIRMED' ? (
            <CheckCircle2 className="size-4 text-tone-success" aria-hidden />
          ) : (
            <MinusCircle className="size-4 text-text-muted" aria-hidden />
          )}
          {s.status === 'CONFIRMED'
            ? 'You confirmed this.'
            : s.status === 'IGNORED'
              ? s.classification === 'OTHER'
                ? 'Nothing to decide: this was closed automatically.'
                : 'You ignored this.'
              : 'A newer reply in this conversation replaced this.'}
        </p>
      )}
    </div>
  );
}
