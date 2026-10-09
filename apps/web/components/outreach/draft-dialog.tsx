'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { CircleAlert, Loader2, X } from 'lucide-react';
import type { JobResult } from '@coldprep/shared';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/shared/form-dialog';
import { ProgressBar } from '@/components/shared/metric';
import { GuidanceField } from './guidance-field';
import { forgetForm, loadForm, saveForm } from './unsaved';
import {
  EMPTY_RECIPIENT,
  NewRecipientFields,
  addRecipient,
  recipientProblem,
  type NewRecipient,
} from './new-recipient';

/** The select's value for someone who is not a contact yet. */
const NEW_PERSON = '__new__';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/**
 * One half-written email per company, wherever on the company's page it was started from, so
 * coming back and starting it from another button does not lose what was typed.
 */
export const draftDialogKey = (companyId: string): string => `draft-dialog:${companyId}`;

/** What the dialog keeps between visits. */
interface DialogMemory {
  contactId: string;
  useAi: boolean;
  guidance: string;
  person: NewRecipient;
}

export interface DraftContact {
  id: string;
  name: string;
  role: string | null;
}

/**
 * Start an email (FR-024): who it is to, and whether to have a model write the first
 * draft. Writing is a queued job with real progress; when it is done the composer
 * opens. A model is a choice, not an assumption: without one, a plain draft is
 * written from your profile.
 */
export function DraftDialog({
  open,
  onOpenChange,
  companyId,
  companyName,
  opportunityId,
  roleTitle,
  contacts,
  defaultContactId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  companyName: string;
  opportunityId?: string;
  roleTitle?: string;
  contacts: DraftContact[];
  defaultContactId?: string;
}): React.ReactElement {
  const router = useRouter();
  const [contactId, setContactId] = React.useState(defaultContactId ?? '');
  const [useAi, setUseAi] = React.useState(true);
  const [guidance, setGuidance] = React.useState('');
  const [person, setPerson] = React.useState<NewRecipient>(EMPTY_RECIPIENT);
  const [phase, setPhase] = React.useState<'form' | 'running' | 'failed'>('form');
  const [message, setMessage] = React.useState('Gathering what you have to say...');
  const [percent, setPercent] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);

  // What was typed last time is still here when it opens again, unless a draft is being
  // written. Leaving the page, or closing the dialog by accident, no longer costs it.
  const memoryKey = draftDialogKey(companyId);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && phase !== 'running') {
      const kept = loadForm<DialogMemory>(memoryKey);
      const stillThere =
        kept?.contactId === '' ||
        kept?.contactId === NEW_PERSON ||
        contacts.some((c) => c.id === kept?.contactId);
      setContactId(defaultContactId ?? (stillThere ? (kept?.contactId ?? '') : ''));
      setUseAi(kept?.useAi ?? true);
      setGuidance(kept?.guidance ?? '');
      setPerson(kept?.person ?? EMPTY_RECIPIENT);
      setPhase('form');
      setError(null);
    }
  }

  React.useEffect(() => {
    if (!open || phase === 'running') return;
    const pristine =
      contactId === (defaultContactId ?? '') &&
      useAi &&
      guidance === '' &&
      person.name === '' &&
      person.email === '' &&
      person.role === '';
    if (pristine) forgetForm(memoryKey);
    else saveForm<DialogMemory>(memoryKey, { contactId, useAi, guidance, person });
  }, [open, phase, memoryKey, contactId, defaultContactId, useAi, guidance, person]);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (contactId === NEW_PERSON) {
      const problem = recipientProblem(person);
      if (problem) {
        setError(problem);
        setPhase('failed');
        return;
      }
    }
    setPhase('running');
    setPercent(3);
    setMessage('Gathering what you have to say...');
    try {
      const recipientId =
        contactId === NEW_PERSON ? await addRecipient(companyId, person) : contactId;
      const job = await apiSend<JobResult>('POST', '/outreach/draft', {
        ...(opportunityId ? { opportunityId } : { companyId }),
        ...(recipientId ? { contactId: recipientId } : {}),
        useAi,
        ...(useAi && guidance.trim() ? { guidance: guidance.trim() } : {}),
      });
      for (let i = 0; i < 120; i += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        const status = await apiFetch<JobResult>(`/jobs/${job.jobId}`);
        if (status.status === 'FAILED')
          throw new Error(status.failureReason ?? 'That did not finish.');
        if (status.status === 'SUCCEEDED' && status.resultRef) {
          forgetForm(memoryKey);
          onOpenChange(false);
          router.push(`/off-campus/outreach/${status.resultRef.entityId}`);
          return;
        }
        if (status.progressMessage) setMessage(status.progressMessage);
        setPercent(Math.max(5, status.progress ?? 0));
      }
      throw new Error('That is taking longer than expected. Try again in a moment.');
    } catch (e) {
      setError(
        e instanceof ApiRequestError || e instanceof Error
          ? e.message
          : 'That did not finish. Try again.',
      );
      setPhase('failed');
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => (phase === 'running' ? undefined : onOpenChange(o))}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-border bg-surface-overlay shadow-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="flex-1">
              <Dialog.Title className="text-[15px] font-semibold text-text">
                Draft an email to {companyName}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-text-secondary">
                {roleTitle ? `About the ${roleTitle} role. ` : ''}
                It is a draft for you to read and change. Nothing is sent.
              </Dialog.Description>
            </div>
            {phase !== 'running' ? (
              <Dialog.Close
                aria-label="Close"
                className="transition-ui flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
              >
                <X className="size-4" aria-hidden />
              </Dialog.Close>
            ) : null}
          </div>

          {phase === 'form' || phase === 'failed' ? (
            <form noValidate onSubmit={(e) => void submit(e)}>
              <div className="flex flex-col gap-4 px-5 py-4">
                {phase === 'failed' && error ? (
                  <p role="alert" className="flex items-start gap-1.5 text-xs text-tone-danger">
                    <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    {error}
                  </p>
                ) : null}
                <FormField
                  label="Who is it to?"
                  htmlFor="draft-contact"
                  hint={
                    contacts.length === 0
                      ? 'You have no contacts here yet. It will be addressed to the team, and you can add a person later.'
                      : undefined
                  }
                >
                  <select
                    id="draft-contact"
                    className={selectClass}
                    value={contactId}
                    onChange={(e) => setContactId(e.target.value)}
                  >
                    <option value="">The {companyName} team</option>
                    <option value={NEW_PERSON}>Someone new...</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.role ? `, ${c.role}` : ''}
                      </option>
                    ))}
                  </select>
                </FormField>
                {contactId === NEW_PERSON ? (
                  <NewRecipientFields idPrefix="draft-person" value={person} onChange={setPerson} />
                ) : null}
                <label className="flex items-start gap-2.5 text-[13px] text-text">
                  <input
                    type="checkbox"
                    checked={useAi}
                    onChange={(e) => setUseAi(e.target.checked)}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span>
                    Have AI write the first draft
                    <span className="block text-xs text-text-secondary">
                      It may use only what is in your profile and what was read about the company,
                      and every claim is checked. Without it, you get a plain draft from your
                      profile.
                    </span>
                  </span>
                </label>
                {useAi ? (
                  <GuidanceField id="draft-guidance" value={guidance} onChange={setGuidance} />
                ) : null}
              </div>
              <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Write the draft
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-4 px-5 py-5">
              <div className="flex items-center gap-2.5" role="status" aria-live="polite">
                <Loader2
                  className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                  aria-hidden
                />
                <p className="text-[13px] text-text">{message}</p>
              </div>
              <ProgressBar value={percent} label="Progress" />
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
