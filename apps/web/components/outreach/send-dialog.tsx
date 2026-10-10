'use client';

import * as React from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, CircleAlert, Loader2, TriangleAlert, X } from 'lucide-react';
import type { DraftIssue, JobResult } from '@coldprep/shared';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { formatBytes } from '@coldprep/shared';
import { formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';

interface Prepared {
  token: string;
  expiresInSeconds: number;
  from: { email: string; provider: string } | null;
  to: { name: string | null; email: string };
  subject: string;
  version: number;
  previous: { sentAt: string; subject: string | null }[];
  attachments: { id: string; fileName: string; sizeBytes: number }[];
  checks: DraftIssue[];
}

type Phase =
  | { name: 'checking' }
  | { name: 'blocked'; reason: string }
  | { name: 'confirm'; prepared: Prepared }
  | { name: 'sending'; message: string }
  | { name: 'sent' }
  | { name: 'failed'; message: string; mayHaveSent: boolean };

/**
 * Sending, in two steps on purpose (FR-026, FR-029).
 *
 * Opening this checks everything and shows exactly what is about to go: from which
 * account, to whom, with what subject. Pressing Send then confirms *that* email: the
 * confirmation is tied to the text that was shown, so an edit after this point cannot be
 * sent under it. When the send is queued, the dialog follows it to the end and says what
 * happened, including the case where ColdPrep cannot tell whether it went.
 */
export function SendDialog({
  open,
  onOpenChange,
  outreachId,
  onFinished,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  outreachId: string;
  onFinished: () => void;
}): React.ReactElement {
  const [phase, setPhase] = React.useState<Phase>({ name: 'checking' });
  const [wasOpen, setWasOpen] = React.useState(open);
  const sendingNow = phase.name === 'sending';

  // Check afresh each time it opens, unless a send is under way.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && phase.name !== 'sending') setPhase({ name: 'checking' });
  }

  React.useEffect(() => {
    if (!open || phase.name !== 'checking') return;
    let live = true;
    apiSend<Prepared>('POST', `/outreach/${outreachId}/send/prepare`)
      .then((prepared) => live && setPhase({ name: 'confirm', prepared }))
      .catch((error: unknown) => {
        if (!live) return;
        setPhase({
          name: 'blocked',
          reason:
            error instanceof ApiRequestError
              ? error.message
              : 'ColdPrep could not check that email. Try again.',
        });
      });
    return () => {
      live = false;
    };
  }, [open, phase.name, outreachId]);

  async function confirm(prepared: Prepared): Promise<void> {
    setPhase({ name: 'sending', message: 'Sending your email...' });
    try {
      const job = await apiSend<JobResult>('POST', `/outreach/${outreachId}/send`, {
        token: prepared.token,
      });
      for (let i = 0; i < 90; i += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        const status = await apiFetch<JobResult>(`/jobs/${job.jobId}`);
        if (status.status === 'SUCCEEDED') {
          setPhase({ name: 'sent' });
          onFinished();
          return;
        }
        if (status.status === 'FAILED') {
          // The email page says whether it may have gone; show the sentence it gave.
          const reason = status.failureReason ?? 'That email was not sent.';
          setPhase({ name: 'failed', message: reason, mayHaveSent: /Sent folder/.test(reason) });
          onFinished();
          return;
        }
        if (status.progressMessage) setPhase({ name: 'sending', message: status.progressMessage });
      }
      setPhase({
        name: 'failed',
        message:
          'ColdPrep has not heard back about that email yet. Check your Sent folder before trying again.',
        mayHaveSent: true,
      });
      onFinished();
    } catch (error) {
      setPhase({
        name: 'failed',
        message: error instanceof ApiRequestError ? error.message : 'That email was not sent.',
        mayHaveSent: false,
      });
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (sendingNow ? undefined : onOpenChange(o))}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-border bg-surface-overlay shadow-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="flex-1">
              <Dialog.Title className="text-[15px] font-semibold text-text">
                {phase.name === 'sent'
                  ? 'Email sent'
                  : phase.name === 'failed'
                    ? phase.mayHaveSent
                      ? 'Check whether it went'
                      : 'Not sent'
                    : 'Send this email?'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-text-secondary">
                {phase.name === 'confirm'
                  ? 'You’re about to send this email from your connected account.'
                  : 'Nothing goes out without your confirmation.'}
              </Dialog.Description>
            </div>
            {!sendingNow ? (
              <Dialog.Close
                aria-label="Close"
                className="transition-ui flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
              >
                <X className="size-4" aria-hidden />
              </Dialog.Close>
            ) : null}
          </div>

          <div className="flex flex-col gap-4 px-5 py-4">
            {phase.name === 'checking' ? (
              <p role="status" className="flex items-center gap-2 text-[13px] text-text-secondary">
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                Checking everything before you send...
              </p>
            ) : null}

            {phase.name === 'blocked' ? (
              <div role="alert" className="flex flex-col gap-2">
                <p className="flex items-start gap-1.5 text-[13px] leading-relaxed text-text">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-tone-warning" aria-hidden />
                  {phase.reason}
                </p>
                {/connect|connected/i.test(phase.reason) ? (
                  <Link
                    href="/settings?section=email"
                    className="text-xs text-link underline underline-offset-2"
                  >
                    Open Email Accounts in Settings
                  </Link>
                ) : null}
              </div>
            ) : null}

            {phase.name === 'confirm' ? (
              <>
                <dl className="grid grid-cols-[3.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
                  <dt className="text-text-muted">From</dt>
                  <dd className="break-all text-text">{phase.prepared.from?.email}</dd>
                  <dt className="text-text-muted">To</dt>
                  <dd className="break-all text-text">
                    {phase.prepared.to.name ? `${phase.prepared.to.name} ` : ''}
                    &lt;{phase.prepared.to.email}&gt;
                  </dd>
                  <dt className="text-text-muted">Subject</dt>
                  <dd className="font-medium text-text">{phase.prepared.subject}</dd>
                  {phase.prepared.attachments.length > 0 ? (
                    <>
                      <dt className="text-text-muted">Files</dt>
                      <dd className="text-text">
                        <ul className="flex flex-col gap-0.5">
                          {phase.prepared.attachments.map((a) => (
                            <li key={a.id} className="break-all">
                              {a.fileName}{' '}
                              <span className="text-text-muted">({formatBytes(a.sizeBytes)})</span>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </>
                  ) : null}
                </dl>
                {phase.prepared.previous.length > 0 ? (
                  <p className="flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary">
                    <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    You have already emailed this address
                    {phase.prepared.previous[0]
                      ? ` (${formatDate(new Date(phase.prepared.previous[0].sentAt))})`
                      : ''}
                    . Make sure a second email is what you want.
                  </p>
                ) : null}
                {phase.prepared.checks.length > 0 ? (
                  <ul className="flex flex-col gap-1">
                    {phase.prepared.checks.map((c, i) => (
                      <li key={i} className="text-xs leading-relaxed text-text-secondary">
                        {c.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-xs leading-relaxed text-text-muted">
                  This confirmation is for this exact email. If you change a word or a file, you
                  will be asked again.
                </p>
              </>
            ) : null}

            {phase.name === 'sending' ? (
              <p
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 text-[13px] text-text"
              >
                <Loader2
                  className="size-4 animate-spin text-primary motion-reduce:animate-none"
                  aria-hidden
                />
                {phase.message}
              </p>
            ) : null}

            {phase.name === 'sent' ? (
              <p
                role="status"
                className="flex items-start gap-2 text-[13px] leading-relaxed text-text"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-tone-success" aria-hidden />
                Your email was sent. It is in your Sent folder, and in this email’s history.
              </p>
            ) : null}

            {phase.name === 'failed' ? (
              <div role="alert" className="flex flex-col gap-2">
                <p className="flex items-start gap-2 text-[13px] leading-relaxed text-text">
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-tone-danger" aria-hidden />
                  {phase.message}
                </p>
                {phase.mayHaveSent ? (
                  <p className="text-xs leading-relaxed text-text-secondary">
                    ColdPrep has not recorded it as sent. Look in your Sent folder first: sending
                    again if it went would email them twice.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
            {phase.name === 'confirm' ? (
              <>
                <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" onClick={() => void confirm(phase.prepared)}>
                  Send
                </Button>
              </>
            ) : phase.name === 'sending' ? null : (
              <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
