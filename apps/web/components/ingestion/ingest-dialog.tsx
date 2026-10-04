'use client';

import * as React from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, CircleAlert, Link2, Loader2, X } from 'lucide-react';
import {
  OPPORTUNITY_TYPES,
  PASTED_TEXT_MIN,
  deniedHostReason,
  humanise,
  type IngestMode,
  type JobResult,
} from '@coldprep/shared';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { FormField } from '@/components/shared/form-dialog';
import { ProgressBar } from '@/components/shared/metric';
import { toast } from '@/components/shared/toaster';

type Source = 'COMPANY' | 'POSTING' | 'PASTE';
type Phase = 'form' | 'running' | 'done' | 'failed';

const SOURCES: { value: Source; label: string; hint: string }[] = [
  { value: 'COMPANY', label: 'Company website', hint: 'A company you want to reach out to' },
  { value: 'POSTING', label: 'Job posting link', hint: 'A specific role' },
  { value: 'PASTE', label: 'Paste text', hint: 'From LinkedIn or anywhere else' },
];

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

export interface IngestTarget {
  id: string;
  name: string;
  websiteUrl?: string | null;
}

/**
 * Add a company or a role from a link or pasted text (FR-020, UI 17).
 *
 * Reading a page is slow and external, so this queues a job and shows its real
 * progress. The student can close the window and keep working; the result
 * arrives as a notice when it is done. Nothing is fetched here: the server reads
 * the page, respects the site's robots.txt, and never reads LinkedIn.
 */
export function IngestDialog({
  open,
  onOpenChange,
  initialSource = 'COMPANY',
  target,
  onFinished,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSource?: Source;
  /** A company already tracked: the read goes into it instead of finding or creating one. */
  target?: IngestTarget | null;
  onFinished?: () => void;
}): React.ReactElement {
  const [source, setSource] = React.useState<Source>(initialSource);
  const [url, setUrl] = React.useState('');
  const [companyName, setCompanyName] = React.useState('');
  const [type, setType] = React.useState('');
  const [text, setText] = React.useState('');
  const [pastedKind, setPastedKind] = React.useState<'PASTED_COMPANY' | 'PASTED_POSTING'>(
    'PASTED_POSTING',
  );
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [phase, setPhase] = React.useState<Phase>('form');
  const [message, setMessage] = React.useState('Reading the page...');
  const [percent, setPercent] = React.useState(0);
  const [resultId, setResultId] = React.useState<string | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const openRef = React.useRef(open);
  const finished = React.useRef(onFinished);
  React.useEffect(() => {
    openRef.current = open;
    finished.current = onFinished;
  });

  // A fresh form each time it opens, unless a read is still running. Adjusting state
  // while rendering (rather than in an effect) is the pattern React recommends for this.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && phase !== 'running') {
      setSource(initialSource);
      setUrl(initialSource === 'COMPANY' && target?.websiteUrl ? target.websiteUrl : '');
      setCompanyName('');
      setType('');
      setText('');
      setErrors({});
      setPhase('form');
      setFailure(null);
    }
  }

  const isUrl = source !== 'PASTE';

  function validate(): Record<string, string> {
    const next: Record<string, string> = {};
    if (isUrl) {
      const trimmed = url.trim();
      if (!trimmed) next.url = 'Paste the link to read.';
      else if (!/^https?:\/\//i.test(trimmed)) next.url = 'The link should start with https://';
      else next.url = deniedHostReason(trimmed) ?? '';
      if (!next.url) delete next.url;
    } else {
      if (text.trim().length < PASTED_TEXT_MIN) {
        next.text = `Paste a little more, at least ${PASTED_TEXT_MIN} characters, so there is something to read.`;
      }
      if (!target && !companyName.trim()) next.companyName = 'Which company is this about?';
    }
    return next;
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const mode: IngestMode = isUrl
      ? source === 'COMPANY'
        ? 'COMPANY_URL'
        : 'JOB_URL'
      : pastedKind;
    const body = {
      mode,
      ...(isUrl ? { url: url.trim() } : { text: text.trim() }),
      ...(companyName.trim() ? { companyName: companyName.trim() } : {}),
      ...(target ? { companyId: target.id } : {}),
      ...(type ? { opportunityType: type } : {}),
    };

    setPhase('running');
    setPercent(2);
    setMessage(isUrl ? 'Reading the page...' : 'Reading what you pasted...');
    try {
      const job = await apiSend<JobResult>('POST', '/ingestion', body);
      await follow(job.jobId);
    } catch (error) {
      fail(
        error instanceof ApiRequestError || error instanceof Error
          ? error.message
          : 'That did not work. Try again.',
      );
    }
  }

  /** Polls the job (SRS 6.6) and shows the message it reports. */
  async function follow(jobId: string): Promise<void> {
    for (let i = 0; i < 180; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const status = await apiFetch<JobResult>(`/jobs/${jobId}`);
      if (status.status === 'FAILED') {
        fail(status.failureReason ?? 'That did not finish. Try again.');
        return;
      }
      if (status.status === 'SUCCEEDED') {
        setResultId(status.resultRef?.entityId ?? null);
        setMessage(status.progressMessage ?? 'Done.');
        setPercent(100);
        setPhase('done');
        if (!openRef.current) toast.success(status.progressMessage ?? 'Finished reading.');
        finished.current?.();
        return;
      }
      if (status.progressMessage) setMessage(status.progressMessage);
      setPercent(Math.max(5, status.progress ?? 0));
    }
    fail('That is taking longer than expected. It may still finish; check back in a moment.');
  }

  function fail(reason: string): void {
    setFailure(reason);
    setPhase('failed');
    if (!openRef.current) toast.error(reason);
  }

  const title = target
    ? source === 'POSTING'
      ? `Add a role at ${target.name}`
      : `Update ${target.name} from its website`
    : source === 'POSTING'
      ? 'Add a role from a posting'
      : 'Add a company from a link';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-border bg-surface-overlay shadow-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="flex-1">
              <Dialog.Title className="text-[15px] font-semibold text-text">{title}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-text-secondary">
                ColdPrep reads public pages only, follows each site&apos;s robots.txt, and never
                reads LinkedIn.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close"
              className="transition-ui flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
            >
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>

          {phase === 'form' ? (
            <form onSubmit={(e) => void submit(e)} noValidate>
              <div className="flex flex-col gap-4 px-5 py-4">
                {!target ? (
                  <div
                    role="group"
                    aria-label="What to read"
                    className="grid grid-cols-3 gap-1 rounded-control border border-border p-0.5"
                  >
                    {SOURCES.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        aria-pressed={source === s.value}
                        onClick={() => {
                          setSource(s.value);
                          setErrors({});
                        }}
                        className={cn(
                          'transition-ui rounded-[6px] px-2 py-2 text-center text-xs',
                          source === s.value
                            ? 'bg-accent-surface font-medium text-text'
                            : 'text-text-secondary hover:text-text',
                        )}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                ) : null}

                {isUrl ? (
                  <>
                    <FormField
                      label={source === 'COMPANY' ? 'Company website' : 'Link to the posting'}
                      htmlFor="ing-url"
                      error={errors.url}
                      hint={
                        source === 'COMPANY'
                          ? 'ColdPrep also reads its careers and about pages if it can find them.'
                          : 'A page on the company’s site or on a job board.'
                      }
                    >
                      <Input
                        id="ing-url"
                        inputMode="url"
                        autoComplete="off"
                        placeholder={
                          source === 'COMPANY'
                            ? 'https://stripe.com'
                            : 'https://company.com/careers/role'
                        }
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        aria-invalid={Boolean(errors.url)}
                      />
                    </FormField>
                    {source === 'POSTING' && !target ? (
                      <FormField
                        label="Company name"
                        htmlFor="ing-company"
                        hint="Only needed when the page does not say who the employer is."
                      >
                        <Input
                          id="ing-company"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          autoComplete="off"
                        />
                      </FormField>
                    ) : null}
                  </>
                ) : (
                  <>
                    <FormField label="What is it?" htmlFor="ing-kind">
                      <select
                        id="ing-kind"
                        className={selectClass}
                        value={pastedKind}
                        onChange={(e) => setPastedKind(e.target.value as typeof pastedKind)}
                      >
                        <option value="PASTED_POSTING">A job or internship posting</option>
                        <option value="PASTED_COMPANY">A description of the company</option>
                      </select>
                    </FormField>
                    {!target ? (
                      <FormField
                        label="Company name"
                        htmlFor="ing-company"
                        error={errors.companyName}
                      >
                        <Input
                          id="ing-company"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          autoComplete="off"
                          aria-invalid={Boolean(errors.companyName)}
                        />
                      </FormField>
                    ) : null}
                    <FormField
                      label="Text"
                      htmlFor="ing-text"
                      error={errors.text}
                      hint="Paste what you can see on the page. Nothing is fetched from LinkedIn."
                    >
                      <Textarea
                        id="ing-text"
                        rows={8}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        aria-invalid={Boolean(errors.text)}
                      />
                    </FormField>
                  </>
                )}

                {source !== 'COMPANY' ? (
                  <FormField
                    label="Kind of role"
                    htmlFor="ing-type"
                    hint="Leave on automatic unless the posting is unclear."
                  >
                    <select
                      id="ing-type"
                      className={selectClass}
                      value={type}
                      onChange={(e) => setType(e.target.value)}
                    >
                      <option value="">Work it out from the posting</option>
                      {OPPORTUNITY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {humanise(t)}
                        </option>
                      ))}
                    </select>
                  </FormField>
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
                  <Link2 className="size-3.5" aria-hidden />
                  {source === 'POSTING' || (pastedKind === 'PASTED_POSTING' && source === 'PASTE')
                    ? 'Read the posting'
                    : 'Read it'}
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-4 px-5 py-5">
              {phase === 'running' ? (
                <>
                  <div className="flex items-center gap-2.5" role="status" aria-live="polite">
                    <Loader2
                      className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                      aria-hidden
                    />
                    <p className="text-[13px] text-text">{message}</p>
                  </div>
                  <ProgressBar value={percent} label="Progress" />
                  <p className="text-xs text-text-muted">
                    This can take a minute. You can close this and keep working; you will be told
                    when it is done.
                  </p>
                </>
              ) : null}

              {phase === 'done' ? (
                <div role="status" className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-tone-success" aria-hidden />
                  <p className="text-[13px] leading-relaxed text-text">{message}</p>
                </div>
              ) : null}

              {phase === 'failed' ? (
                <div role="alert" className="flex items-start gap-2.5">
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-tone-danger" aria-hidden />
                  <p className="text-[13px] leading-relaxed text-text">{failure}</p>
                </div>
              ) : null}

              <div className="flex justify-end gap-2">
                {phase === 'running' ? (
                  <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                    Keep working
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setPhase('form');
                        setFailure(null);
                        setUrl('');
                        setText('');
                      }}
                    >
                      {phase === 'done' ? 'Add another' : 'Try again'}
                    </Button>
                    {phase === 'done' && resultId ? (
                      <Button asChild variant="primary" size="sm">
                        <Link href={`/companies/${resultId}`} onClick={() => onOpenChange(false)}>
                          Open company
                        </Link>
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
