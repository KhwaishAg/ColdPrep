'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  Circle,
  CircleAlert,
  Eye,
  Loader2,
  Save,
  Send,
  TriangleAlert,
} from 'lucide-react';
import {
  blocking,
  checkDraft,
  personalization,
  type DraftIssue,
  type JobResult,
} from '@coldprep/shared';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { Section, SectionRow } from '@/components/layout/section';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { AiMark } from '@/components/ai/ai-mark';
import { DataState } from '@/components/shared/data-state';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { SkeletonRows } from '@/components/shared/skeleton';
import { ProgressBar } from '@/components/shared/metric';
import { toast } from '@/components/shared/toaster';
import { PreviewDialog } from './dialogs';
import { SendDialog } from './send-dialog';
import { SendStatus } from './send-status';
import {
  EMPTY_RECIPIENT,
  NewRecipientFields,
  addRecipient,
  recipientProblem,
  type NewRecipient,
} from './new-recipient';
import { WriteAgainDialog } from './write-again-dialog';
import { Attachments } from './attachments';
import { FollowUpPanel } from '@/components/follow-ups/follow-up-panel';
import { StopContact } from '@/components/follow-ups/stop-contact';
import { forgetUnsavedEmail, loadUnsavedEmail, saveUnsavedEmail } from './unsaved';
import type { OutreachDetail } from './types';

const STATUS_LABEL: Record<OutreachDetail['status'], string> = {
  DRAFT: 'Draft',
  QUEUED: 'Sending',
  SENT: 'Sent',
  DELIVERY_FAILED: 'Not sent',
  REPLIED: 'Replied',
  BOUNCED: 'Bounced',
  STOPPED: 'Stopped',
};

const selectClass =
  'h-10 w-full rounded-control border border-border bg-surface px-2.5 text-[13px] text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/**
 * The outreach composer (UI §20, FR-024, FR-025, FR-026).
 *
 * A professional email editor, not a chat: the recipient on the left, the email in
 * the middle, and on the right what the draft draws on. Nothing here sends: the
 * Send button opens the confirmation (FR-026) and, until email is connected in the
 * next step, says why it cannot go.
 *
 * Every claim is checked against the student's profile and the company's details
 * as they type, with the same checks that judged the draft when it was written, so
 * an edit that adds a number or a name not in the profile is flagged straight away.
 */
export function Composer({ id }: { id: string }): React.ReactElement {
  const detail = useApiResource<OutreachDetail>(`/outreach/${id}`);
  return (
    <DataState
      status={detail.status}
      data={detail.data}
      loading={<SkeletonRows rows={6} />}
      empty={{
        iconName: 'Mail',
        title: 'That draft is not here.',
        description: 'It may have been discarded.',
      }}
      error={{ message: detail.error?.message, onRetry: detail.reload }}
    >
      {(d) => <Editor key={d.draft?.id ?? d.id} detail={d} reload={detail.reload} />}
    </DataState>
  );
}

function Editor({
  detail: d,
  reload,
}: {
  detail: OutreachDetail;
  reload: () => void;
}): React.ReactElement {
  const router = useRouter();
  // Edits not yet saved survive leaving this page and coming back (see ./unsaved).
  const [restored] = React.useState(() => restoreUnsaved(d));
  const [restoredAt, setRestoredAt] = React.useState<number | null>(restored?.at ?? null);
  const [subject, setSubject] = React.useState(restored?.subject ?? d.draft?.subject ?? '');
  const [body, setBody] = React.useState(restored?.body ?? d.draft?.body ?? '');
  const [saving, setSaving] = React.useState(false);
  const [writing, setWriting] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const [askAgain, setAskAgain] = React.useState(false);
  const [addingPerson, setAddingPerson] = React.useState(false);
  const [person, setPerson] = React.useState<NewRecipient>(EMPTY_RECIPIENT);
  const [contactEmail, setContactEmail] = React.useState('');
  const [recipientError, setRecipientError] = React.useState<string | null>(null);
  const [savingRecipient, setSavingRecipient] = React.useState(false);

  const saved = d.draft;
  const dirty = saved ? subject !== saved.subject || body !== saved.body : false;
  // A draft, or one that failed to send: both are still the student's to change.
  // One that is going, or has gone, is not.
  const editable = d.status === 'DRAFT' || d.status === 'DELIVERY_FAILED';

  // Keep what is typed while it is unsaved, and let go of it once it is saved, sent or gone.
  React.useEffect(() => {
    if (!saved || !editable) {
      forgetUnsavedEmail(d.id);
      return;
    }
    if (dirty) saveUnsavedEmail(d.id, { subject, body, version: saved.version });
    else forgetUnsavedEmail(d.id);
  }, [d.id, saved, editable, dirty, subject, body]);

  // Warn before leaving with edits that are not saved.
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // The same checks that judged the draft, run on what is typed now.
  const live = React.useMemo(() => {
    if (!d.context) return { issues: d.issues, panel: d.panel };
    const text = { subject, body };
    return { issues: checkDraft(text, d.context), panel: personalization(d.context, text) };
  }, [d.context, d.issues, d.panel, subject, body]);
  const fix = blocking(live.issues);
  const check = live.issues.filter((i) => i.severity === 'CHECK');

  async function save(): Promise<void> {
    setError(null);
    setSaving(true);
    try {
      await apiSend('PATCH', `/outreach/${d.id}/draft`, { subject, body });
      toast.success('Draft saved');
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  /** A new version. `note` is what the student said to focus on; left out, the last one stays. */
  async function rewrite(useAi: boolean, note?: string): Promise<void> {
    setError(null);
    setWriting(useAi ? 'Gathering what you have to say...' : 'Writing from your profile...');
    try {
      const job = await apiSend<JobResult>('POST', '/outreach/draft', {
        outreachId: d.id,
        useAi,
        ...(note !== undefined ? { guidance: note } : {}),
      });
      for (let i = 0; i < 120; i += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        const status = await apiFetch<JobResult>(`/jobs/${job.jobId}`);
        if (status.status === 'FAILED')
          throw new Error(status.failureReason ?? 'That did not finish.');
        if (status.status === 'SUCCEEDED') {
          toast.success(status.progressMessage ?? 'A new version is ready');
          reload();
          return;
        }
        if (status.progressMessage) setWriting(status.progressMessage);
      }
      throw new Error('That is taking longer than expected. Try again in a moment.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not finish.');
    } finally {
      setWriting(null);
    }
  }

  async function restore(version: number): Promise<void> {
    try {
      await apiSend('POST', `/outreach/${d.id}/draft/restore/${version}`);
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not bring that back.');
    }
  }

  async function setRecipient(contactId: string): Promise<void> {
    try {
      await apiSend('PATCH', `/outreach/${d.id}/recipient`, { contactId: contactId || null });
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not change the recipient.');
    }
  }

  /** Someone typed in here: saved as a contact at the company, then made who it is to. */
  async function addPerson(): Promise<void> {
    const problem = recipientProblem(person);
    if (problem) {
      setRecipientError(problem);
      return;
    }
    setRecipientError(null);
    setSavingRecipient(true);
    try {
      const contactId = await addRecipient(d.company.id, person);
      await apiSend('PATCH', `/outreach/${d.id}/recipient`, { contactId });
      setPerson(EMPTY_RECIPIENT);
      setAddingPerson(false);
      toast.success('Added. Use “Write again” to address the email to them.');
      reload();
    } catch (e) {
      setRecipientError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setSavingRecipient(false);
    }
  }

  /** The address of a contact who had none. */
  async function saveContactEmail(): Promise<void> {
    if (!d.contact) return;
    const problem = recipientProblem({ name: d.contact.name, email: contactEmail, role: '' });
    if (problem) {
      setRecipientError(problem);
      return;
    }
    setRecipientError(null);
    setSavingRecipient(true);
    try {
      await apiSend('PUT', `/contacts/${d.contact.id}`, {
        name: d.contact.name,
        ...(d.contact.role ? { role: d.contact.role } : {}),
        email: contactEmail.trim(),
      });
      setContactEmail('');
      toast.success('Email address saved');
      reload();
    } catch (e) {
      setRecipientError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setSavingRecipient(false);
    }
  }

  async function discard(): Promise<void> {
    try {
      await apiSend('DELETE', `/outreach/${d.id}`);
      forgetUnsavedEmail(d.id);
      toast.success('Draft discarded');
      router.push('/off-campus');
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not discard that.');
    }
  }

  const isAi = Boolean(saved?.isAiGenerated) && !dirty;

  return (
    <>
      <div className="mb-4">
        <Link
          href="/off-campus"
          className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          Off-Campus
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1>
            {d.followUpOf ? 'Follow-up to' : 'Email to'}{' '}
            {d.contact?.name ?? `${d.company.name} team`}
          </h1>
          <Badge appearance="outline">{STATUS_LABEL[d.status]}</Badge>
          {d.isDemo ? <Badge appearance="outline">Demo</Badge> : null}
        </div>
        <p className="mt-0.5 text-[13px] text-text-secondary">
          {d.opportunity ? `About ${d.opportunity.title}. ` : ''}
          You read and approve every email. Nothing is sent without you.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)_19rem]">
        {/* ---- the email ---------------------------------------------------- */}
        <div className="order-1 flex min-w-0 flex-col gap-4 lg:order-2">
          <Section
            title="Email"
            iconName="Mail"
            meta={saved ? `Version ${saved.version}` : undefined}
            action={
              editable && !d.followUpOf ? (
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setAskAgain(true)}
                    disabled={dirty || writing !== null}
                    title={dirty ? 'Save your changes first' : 'Write a new version with AI'}
                  >
                    Write again
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void rewrite(false)}
                    disabled={dirty || writing !== null}
                    title={
                      dirty ? 'Save your changes first' : 'A plain draft from your profile, no AI'
                    }
                  >
                    Plain draft
                  </Button>
                </div>
              ) : null
            }
          >
            <div className="flex flex-col gap-3 px-4 py-3.5">
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
                {isAi ? (
                  <>
                    <AiMark label="AI-written draft" />
                    <span>Not edited yet. Read it, and change anything that is not you.</span>
                  </>
                ) : saved?.editedByUserAt || dirty ? (
                  <span>Edited by you.</span>
                ) : (
                  <span>Written from your profile, with no AI.</span>
                )}
              </p>

              {restoredAt && dirty ? (
                <p
                  role="status"
                  className="flex flex-wrap items-center gap-x-2 text-xs text-text-secondary"
                >
                  We kept your unsaved changes from {formatDateTime(new Date(restoredAt))}. Save to
                  keep them.
                  <button
                    type="button"
                    className="text-link underline underline-offset-2"
                    onClick={() => {
                      setSubject(saved?.subject ?? '');
                      setBody(saved?.body ?? '');
                      setRestoredAt(null);
                    }}
                  >
                    Go back to the saved version
                  </button>
                </p>
              ) : null}

              {writing ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 text-xs text-text-secondary"
                >
                  <Loader2
                    className="size-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                  {writing}
                </div>
              ) : null}
              {error ? (
                <p role="alert" className="flex items-center gap-1.5 text-xs text-tone-danger">
                  <CircleAlert className="size-3.5 shrink-0" aria-hidden />
                  {error}
                </p>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="mail-subject" className="text-xs font-medium text-text">
                  Subject
                </label>
                <Input
                  id="mail-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  disabled={!editable}
                  maxLength={200}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="mail-body" className="text-xs font-medium text-text">
                  Message
                </label>
                <Textarea
                  id="mail-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  disabled={!editable}
                  rows={16}
                  className="min-h-80 text-[14px] leading-[1.7]"
                />
                <p className="text-[11px] text-text-muted">
                  {body.trim() ? body.trim().split(/\s+/).length : 0} words
                  {dirty
                    ? ' · unsaved changes'
                    : saved
                      ? ` · saved ${formatDateTime(new Date(saved.createdAt))}`
                      : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                <Button
                  variant="secondary"
                  onClick={() => void save()}
                  disabled={!editable || !dirty || saving}
                >
                  {saving ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Save className="size-4" aria-hidden />
                  )}
                  Save draft
                </Button>
                <Button variant="secondary" onClick={() => setPreview(true)}>
                  <Eye className="size-4" aria-hidden />
                  Preview
                </Button>
                <Button
                  variant="primary"
                  onClick={() => setSending(true)}
                  disabled={!editable || dirty || !d.send.available || fix.length > 0}
                  title={
                    dirty
                      ? 'Save your changes first'
                      : (d.send.reason ??
                        (fix.length > 0 ? 'Fix what the checks found first' : undefined))
                  }
                >
                  <Send className="size-4" aria-hidden />
                  Send email
                </Button>
                {editable ? (
                  confirmDiscard ? (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void discard()}
                      className="ml-auto"
                    >
                      Confirm discard
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDiscard(true)}
                      className="ml-auto"
                    >
                      Discard draft
                    </Button>
                  )
                ) : null}
              </div>
            </div>
          </Section>

          <Attachments detail={d} editable={editable} reload={reload} />

          <FollowUpPanel detail={d} reload={reload} />

          <Checks fix={fix} check={check} />

          <SendStatus detail={d} dirty={dirty} fixCount={fix.length} reload={reload} />

          {d.versions.length > 1 ? (
            <Section title="Earlier versions" iconName="Clock" meta={String(d.versions.length - 1)}>
              {d.versions.slice(1).map((v) => (
                <SectionRow key={v.id}>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-text">
                      Version {v.version}{' '}
                      <span className="text-xs text-text-muted">
                        {v.isAiGenerated
                          ? 'AI-written'
                          : v.editedByUserAt
                            ? 'edited by you'
                            : 'written from your profile'}
                      </span>
                    </p>
                    <p className="text-xs text-text-muted">
                      {formatDateTime(new Date(v.createdAt))}
                    </p>
                  </div>
                  {editable ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void restore(v.version)}
                      disabled={dirty}
                    >
                      Bring back
                    </Button>
                  ) : null}
                </SectionRow>
              ))}
            </Section>
          ) : null}
        </div>

        {/* ---- the recipient ---------------------------------------------------- */}
        <div className="order-2 min-w-0 lg:order-1">
          <Section title="Recipient" iconName="Users">
            <div className="flex flex-col gap-3 px-4 py-3.5">
              <div className="flex items-start gap-2.5">
                <CompanyAvatar name={d.company.name} logoUrl={d.company.logoUrl} />
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-text">
                    {d.contact?.name ?? 'No one in particular yet'}
                  </p>
                  {d.contact?.role ? (
                    <p className="text-xs text-text-secondary">{d.contact.role}</p>
                  ) : null}
                  <Link
                    href={`/companies/${d.company.id}`}
                    className="text-xs text-link underline underline-offset-2"
                  >
                    {d.company.name}
                  </Link>
                  {d.contact?.email ? (
                    <p className="mt-0.5 text-xs break-all text-text-secondary">
                      {d.contact.email}
                    </p>
                  ) : null}
                </div>
              </div>

              {editable ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="mail-to" className="text-xs font-medium text-text">
                    Send it to
                  </label>
                  <select
                    id="mail-to"
                    className={selectClass}
                    value={d.contact?.id ?? ''}
                    onChange={(e) => void setRecipient(e.target.value)}
                    disabled={dirty}
                  >
                    <option value="">No one in particular yet</option>
                    {d.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.role ? `, ${c.role}` : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-text-muted">
                    Changing who it is to does not rewrite the email. Use “Write again” for that.
                  </p>
                </div>
              ) : null}

              {editable && addingPerson ? (
                <div className="flex flex-col gap-3 rounded-control border border-border bg-surface-2 p-3">
                  <NewRecipientFields
                    idPrefix="mail-person"
                    value={person}
                    onChange={setPerson}
                    disabled={savingRecipient}
                  />
                  {recipientError ? (
                    <p role="alert" className="text-xs text-tone-danger">
                      {recipientError}
                    </p>
                  ) : null}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={savingRecipient}
                      onClick={() => void addPerson()}
                    >
                      Add and use
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setAddingPerson(false);
                        setRecipientError(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : editable ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setAddingPerson(true);
                    setRecipientError(null);
                  }}
                >
                  {d.contact ? 'Send to someone else' : 'Add who it is to'}
                </Button>
              ) : null}

              {d.contact?.email ? (
                <StopContact
                  contactId={d.contact.id}
                  name={d.contact.name}
                  stopped={d.stopped}
                  onChanged={reload}
                />
              ) : null}

              {!d.contact ? (
                <p className="text-xs leading-relaxed text-text-secondary">
                  This is addressed to the team, and has no email address to send to. Add the person
                  you are writing to, or choose a contact above.
                </p>
              ) : !d.recipientHasEmail ? (
                <div className="flex flex-col gap-2">
                  <p className="flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary">
                    <TriangleAlert
                      className="mt-0.5 size-3.5 shrink-0 text-tone-warning"
                      aria-hidden
                    />
                    There is no email address for {d.contact.name} yet. Add it to send this.
                  </p>
                  {editable ? (
                    <>
                      <label htmlFor="mail-contact-email" className="text-xs font-medium text-text">
                        Their email address
                      </label>
                      <Input
                        id="mail-contact-email"
                        type="email"
                        autoComplete="off"
                        value={contactEmail}
                        disabled={savingRecipient}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                      {recipientError && !addingPerson ? (
                        <p role="alert" className="text-xs text-tone-danger">
                          {recipientError}
                        </p>
                      ) : null}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={savingRecipient}
                        onClick={() => void saveContactEmail()}
                      >
                        Save address
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Section>
        </div>

        {/* ---- what it draws on ------------------------------------------------- */}
        <div className="order-3 min-w-0">
          <Personalization panel={live.panel} />
        </div>
      </div>

      <PreviewDialog
        open={preview}
        onOpenChange={setPreview}
        from={d.context?.student.name ?? 'You'}
        to={
          d.contact
            ? `${d.contact.name}${d.contact.email ? ` <${d.contact.email}>` : ' (no address yet)'}`
            : `${d.company.name} team (no address yet)`
        }
        subject={subject}
        body={body}
        fix={fix}
        check={check}
      />
      <SendDialog open={sending} onOpenChange={setSending} outreachId={d.id} onFinished={reload} />
      <WriteAgainDialog
        open={askAgain}
        onOpenChange={setAskAgain}
        initialNote={d.guidance ?? ''}
        memoryKey={`write-again:${d.id}`}
        onSubmit={(note) => void rewrite(true, note)}
      />
    </>
  );
}

/**
 * Edits kept from an earlier visit, if they were made on the version that is saved now and
 * differ from it. Anything else is stale and is let go.
 */
function restoreUnsaved(d: OutreachDetail): { subject: string; body: string; at: number } | null {
  const saved = d.draft;
  if (!saved || (d.status !== 'DRAFT' && d.status !== 'DELIVERY_FAILED')) return null;
  const kept = loadUnsavedEmail(d.id);
  if (!kept) return null;
  const { subject, body, version } = kept.value;
  if (version !== saved.version || (subject === saved.subject && body === saved.body)) {
    forgetUnsavedEmail(d.id);
    return null;
  }
  return { subject, body, at: kept.at };
}

function Checks({ fix, check }: { fix: DraftIssue[]; check: DraftIssue[] }): React.ReactElement {
  return (
    <Section
      title="Checks"
      iconName="ShieldCheck"
      description="Every claim in this email is compared with your profile and what ColdPrep read about the company."
    >
      <div className="flex flex-col gap-2 px-4 py-3.5">
        {fix.length === 0 && check.length === 0 ? (
          <p className="flex items-start gap-1.5 text-[13px] text-text">
            <Check className="mt-0.5 size-3.5 shrink-0 text-tone-success" aria-hidden />
            Everything in this email comes from your profile or the company’s details.
          </p>
        ) : null}
        {fix.map((i, n) => (
          <p key={`f${n}`} className="flex items-start gap-1.5 text-xs leading-relaxed text-text">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-tone-warning" aria-hidden />
            <span>
              <span className="font-medium">Fix before sending: </span>
              {i.message}
            </span>
          </p>
        ))}
        {check.map((i, n) => (
          <p
            key={`c${n}`}
            className="flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary"
          >
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <span className="font-medium text-text">Worth a look: </span>
              {i.message}
            </span>
          </p>
        ))}
      </div>
    </Section>
  );
}

function Personalization({
  panel,
}: {
  panel: ReturnType<typeof personalization> | null;
}): React.ReactElement {
  const list = (
    items: { key: string; label: string; used: boolean }[],
    empty: string,
  ): React.ReactElement =>
    items.length === 0 ? (
      <p className="text-xs text-text-muted">{empty}</p>
    ) : (
      <ul className="flex flex-col gap-1">
        {items.map((s) => (
          <li key={s.key} className="flex items-start gap-1.5 text-[13px]">
            {s.used ? (
              <Check className="mt-0.5 size-3.5 shrink-0 text-tone-success" aria-hidden />
            ) : (
              <Circle className="mt-0.5 size-3.5 shrink-0 text-text-muted" aria-hidden />
            )}
            <span className={cn(s.used ? 'text-text' : 'text-text-muted')}>
              {s.label}
              <span className="sr-only">
                {s.used ? ' (used in this email)' : ' (not used yet)'}
              </span>
            </span>
            {!s.used ? <span className="ml-auto text-[11px] text-text-muted">not used</span> : null}
          </li>
        ))}
      </ul>
    );

  return (
    <Section title="Personalization" iconName="Target">
      <div className="flex flex-col gap-4 px-4 py-3.5">
        {panel ? (
          <>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-text">Company signals</h3>
              {list(
                panel.company,
                'Nothing has been read about this company yet. Read its website from the company page.',
              )}
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-text">Your relevant experience</h3>
              {list(
                panel.experience,
                'Add projects, experience or skills with evidence to your profile.',
              )}
            </div>
            <div>
              <ProgressBar value={panel.strength} label="Personalization strength" />
              <details className="mt-2 text-xs text-text-secondary">
                <summary className="cursor-pointer hover:text-text focus-visible:outline-2 focus-visible:outline-ring">
                  How this is worked out
                </summary>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {panel.parts.map((p) => (
                    <li key={p.label} className="flex justify-between gap-2">
                      <span>{p.label}</span>
                      <span className="tabular text-text-muted">
                        {p.points} of {p.max}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 leading-relaxed">
                  This counts what is in the email. It is not an AI’s opinion, and it changes as you
                  edit.
                </p>
              </details>
            </div>
          </>
        ) : (
          <p className="text-xs text-text-muted">Nothing to measure yet.</p>
        )}
      </div>
    </Section>
  );
}
