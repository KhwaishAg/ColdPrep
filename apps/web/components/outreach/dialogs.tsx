'use client';

import * as React from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { CircleAlert, TriangleAlert, X } from 'lucide-react';
import type { DraftIssue } from '@coldprep/shared';
import { Button } from '@/components/ui/button';

function Shell({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  wide?: boolean;
}): React.ReactElement {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className={`fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-border bg-surface-overlay shadow-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 ${wide ? 'max-w-2xl' : 'max-w-md'}`}
        >
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="flex-1">
              <Dialog.Title className="text-[15px] font-semibold text-text">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-0.5 text-xs text-text-secondary">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label="Close"
              className="transition-ui flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
            >
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-4 px-5 py-4">{children}</div>
          <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Problems({
  fix,
  check,
}: {
  fix: DraftIssue[];
  check?: DraftIssue[];
}): React.ReactElement | null {
  if (fix.length === 0 && (!check || check.length === 0)) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {fix.map((i, n) => (
        <li key={`f${n}`} className="flex items-start gap-1.5 text-xs leading-relaxed text-text">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-tone-warning" aria-hidden />
          <span>
            <span className="font-medium">Fix before sending: </span>
            {i.message}
          </span>
        </li>
      ))}
      {(check ?? []).map((i, n) => (
        <li
          key={`c${n}`}
          className="flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{i.message}</span>
        </li>
      ))}
    </ul>
  );
}

/** What the recipient will see (UI §20). Nothing is sent from here. */
export function PreviewDialog({
  open,
  onOpenChange,
  from,
  to,
  subject,
  body,
  fix,
  check,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  from: string;
  to: string;
  subject: string;
  body: string;
  fix: DraftIssue[];
  check: DraftIssue[];
}): React.ReactElement {
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title="Preview"
      description="This is how the email will read. Nothing is sent from here."
      wide
      footer={
        <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
          Back to editing
        </Button>
      }
    >
      <div className="rounded-control border border-border bg-surface">
        <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1 border-b border-border-subtle px-4 py-3 text-xs">
          <dt className="text-text-muted">From</dt>
          <dd className="text-text">{from}</dd>
          <dt className="text-text-muted">To</dt>
          <dd className="break-all text-text">{to}</dd>
          <dt className="text-text-muted">Subject</dt>
          <dd className="font-medium text-text">{subject || '(no subject)'}</dd>
        </dl>
        <div
          data-testid="preview-body"
          className="px-4 py-4 text-[14px] leading-[1.7] whitespace-pre-wrap text-text"
        >
          {body}
        </div>
      </div>
      <Problems fix={fix} check={check} />
    </Shell>
  );
}

/**
 * FR-026: a send needs an explicit confirmation immediately beforehand. The dialog is
 * built now; the button stays off until email is connected in the next step.
 */
export function SendDialog({
  open,
  onOpenChange,
  to,
  subject,
  fix,
  reason,
  available,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  to: string;
  subject: string;
  fix: DraftIssue[];
  reason: string;
  available: boolean;
}): React.ReactElement {
  const blocked = !available || fix.length > 0;
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title="Send this email?"
      description="You’re about to send this email from your connected account."
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" disabled={blocked}>
            Send
          </Button>
        </>
      }
    >
      <dl className="grid grid-cols-[3.5rem_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-text-muted">To</dt>
        <dd className="text-text">{to}</dd>
        <dt className="text-text-muted">Subject</dt>
        <dd className="font-medium text-text">{subject || '(no subject)'}</dd>
      </dl>
      <Problems fix={fix} />
      {!available ? (
        <p className="rounded-control border border-border bg-surface-2 px-3 py-2 text-xs leading-relaxed text-text-secondary">
          {reason}{' '}
          <Link href="/integrations" className="text-primary hover:underline">
            Open Integrations
          </Link>
        </p>
      ) : null}
    </Shell>
  );
}
