'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, CircleAlert, Loader2, TriangleAlert } from 'lucide-react';
import { formatDateTime } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import type { OutreachDetail } from './types';

/**
 * Where an email stands, and its visible send history (FR-029).
 *
 * One place says whether it is sending, sent or not sent, and why. An email that may
 * have gone, because the connection dropped before an answer came back, says so in
 * so many words and never reads as a plain failure: the student is told to look in the
 * Sent folder before sending again, since sending again could email them twice.
 */
export function SendStatus({
  detail: d,
  dirty,
  fixCount,
  reload,
}: {
  detail: OutreachDetail;
  dirty: boolean;
  fixCount: number;
  reload: () => void;
}): React.ReactElement | null {
  // While it is going, keep looking until it has gone or failed.
  React.useEffect(() => {
    if (d.status !== 'QUEUED') return;
    const timer = window.setInterval(reload, 2500);
    return () => window.clearInterval(timer);
  }, [d.status, reload]);

  const latest = d.attempts[0];
  const mayHaveSent = d.status === 'DELIVERY_FAILED' && Boolean(latest?.mayHaveSent);

  return (
    <>
      <Section title="Sending" iconName="Send">
        <div className="flex flex-col gap-2 px-4 py-3.5" aria-live="polite">
          {d.status === 'QUEUED' ? (
            <p role="status" className="flex items-center gap-2 text-[13px] text-text">
              <Loader2
                className="size-4 animate-spin text-primary motion-reduce:animate-none"
                aria-hidden
              />
              Sending your email...
            </p>
          ) : null}

          {d.status === 'SENT' || d.status === 'REPLIED' ? (
            <p className="flex items-start gap-2 text-[13px] leading-relaxed text-text">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-tone-success" aria-hidden />
              <span>
                Sent
                {d.sentAt ? ` ${formatDateTime(new Date(d.sentAt))}` : ''}
                {d.messages[0]
                  ? ` from ${d.messages[0].fromEmail} to ${d.messages[0].toEmails.join(', ')}`
                  : ''}
                . It is in your Sent folder.
                {d.attachments.length > 0
                  ? ` With ${d.attachments.length === 1 ? '1 file' : `${d.attachments.length} files`}: ${d.attachments.map((a) => a.fileName).join(', ')}.`
                  : ''}
              </span>
            </p>
          ) : null}

          {d.status === 'DELIVERY_FAILED' ? (
            <div role="alert" className="flex flex-col gap-1.5">
              <p className="flex items-start gap-2 text-[13px] leading-relaxed text-text">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-tone-danger" aria-hidden />
                <span>
                  {mayHaveSent ? 'ColdPrep cannot tell whether this went. ' : 'This was not sent. '}
                  {d.lastError}
                </span>
              </p>
              {mayHaveSent ? (
                <p className="text-xs leading-relaxed text-text-secondary">
                  It is not recorded as sent. Check your Sent folder first; sending again if it went
                  would email them twice. If it is not there, you can send it again.
                </p>
              ) : (
                <p className="text-xs text-text-secondary">
                  Nothing went out. You can send it again.
                </p>
              )}
            </div>
          ) : null}

          {d.status === 'DRAFT' || d.status === 'DELIVERY_FAILED' ? (
            d.send.available && !dirty && fixCount === 0 ? (
              <p className="text-xs text-text-secondary">
                Ready to send from {d.send.account?.email}. You will be asked to confirm first.
              </p>
            ) : d.send.reason || dirty || fixCount > 0 ? (
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-tone-warning" aria-hidden />
                <span>
                  {dirty
                    ? 'Save your changes, then you can send.'
                    : (d.send.reason ?? 'Fix what the checks found, then you can send.')}{' '}
                  {!d.send.account ? (
                    <Link
                      href="/settings?section=email"
                      className="text-link underline underline-offset-2"
                    >
                      Open Email Accounts
                    </Link>
                  ) : null}
                </span>
              </p>
            ) : null
          ) : null}
        </div>
      </Section>

      {d.attempts.length > 0 ? (
        <Section
          title="Send history"
          iconName="Clock"
          meta={String(d.attempts.length)}
          description="Every attempt to send this email, and what it came to."
        >
          {d.attempts.map((a) => (
            <SectionRow key={a.id}>
              {a.outcome === 'SENT' ? (
                <CheckCircle2 className="size-4 shrink-0 text-tone-success" aria-hidden />
              ) : (
                <CircleAlert className="size-4 shrink-0 text-tone-warning" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-text">
                  {a.outcome === 'SENT'
                    ? 'Sent'
                    : a.mayHaveSent
                      ? 'Could not confirm it was sent'
                      : 'Not sent'}
                </p>
                <p className="text-xs text-text-muted">{formatDateTime(new Date(a.at))}</p>
              </div>
            </SectionRow>
          ))}
        </Section>
      ) : null}
    </>
  );
}
