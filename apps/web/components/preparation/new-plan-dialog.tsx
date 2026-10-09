'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ROUND_KINDS, ROUND_LABELS, type RoundKind } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Input } from '@/components/ui/input';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import type { ApplicationRow, CompanyListRow } from '@/components/applications/types';
import type { Plan } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

export interface NewPlanTarget {
  /** Fixed when the dialog opens from an application or a company page. */
  applicationId?: string;
  companyId?: string;
  round?: RoundKind;
  title?: string;
}

/**
 * Start a plan (FR-060): for an application, for a company, or just for a kind of round. The
 * plan begins with the topics that round calls for, which can be changed afterwards, so this
 * asks for as little as possible.
 */
export function NewPlanDialog({
  target,
  onOpenChange,
}: {
  target: NewPlanTarget | null;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement | null {
  if (!target) return null;
  return <Form target={target} onOpenChange={onOpenChange} />;
}

function Form({
  target,
  onOpenChange,
}: {
  target: NewPlanTarget;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const router = useRouter();
  const fixed = Boolean(target.applicationId || target.companyId);
  const applications = useApiResource<ApplicationRow[]>(fixed ? null : '/applications');
  const companies = useApiResource<CompanyListRow[]>(fixed ? null : '/companies');
  const [round, setRound] = React.useState<RoundKind>(target.round ?? 'TECHNICAL');
  const [link, setLink] = React.useState(
    target.applicationId
      ? `application:${target.applicationId}`
      : target.companyId
        ? `company:${target.companyId}`
        : '',
  );
  const [title, setTitle] = React.useState(target.title ?? '');
  const [date, setDate] = React.useState('');
  const [adapt, setAdapt] = React.useState(true);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setPending(true);
    const [kind, id] = link.split(':');
    try {
      const plan = await apiSend<Plan>('POST', '/preparation/plans', {
        roundKind: round,
        adapt,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(kind === 'application' && id ? { applicationId: id } : {}),
        ...(kind === 'company' && id ? { companyId: id } : {}),
        ...(date ? { targetDate: new Date(`${date}T09:00:00`).toISOString() } : {}),
      });
      toast.success('Plan started');
      window.dispatchEvent(new Event('coldprep:changed'));
      onOpenChange(false);
      router.push(`/preparation/${plan.id}`);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not start that plan. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Start a preparation plan"
      description="It begins with the topics that kind of round usually covers. You can change them."
      submitLabel="Start plan"
      pending={pending}
      error={error}
      onSubmit={(e) => void submit(e)}
    >
      <FormField label="What are you preparing for?" htmlFor="plan-round">
        <select
          id="plan-round"
          value={round}
          onChange={(e) => setRound(e.target.value as RoundKind)}
          className={selectClass}
        >
          {ROUND_KINDS.map((k) => (
            <option key={k} value={k}>
              {ROUND_LABELS[k]}
            </option>
          ))}
        </select>
      </FormField>

      {fixed ? null : (
        <FormField
          label="For which company or role?"
          htmlFor="plan-link"
          hint="Optional. Leave it empty for a general plan."
        >
          <select
            id="plan-link"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            className={selectClass}
          >
            <option value="">No company in particular</option>
            {(applications.data ?? []).length > 0 ? (
              <optgroup label="Applications">
                {(applications.data ?? []).map((a) => (
                  <option key={a.id} value={`application:${a.id}`}>
                    {a.opportunity.company.name} — {a.opportunity.title}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {(companies.data ?? []).length > 0 ? (
              <optgroup label="Companies">
                {(companies.data ?? []).map((c) => (
                  <option key={c.id} value={`company:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </FormField>
      )}

      <FormField
        label="Name"
        htmlFor="plan-title"
        hint="Optional. ColdPrep names it from the above."
      >
        <Input
          id="plan-title"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormField>

      <label className="flex items-start gap-2.5 text-[13px] text-text">
        <input
          type="checkbox"
          checked={adapt}
          onChange={(e) => setAdapt(e.target.checked)}
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          Shape it by what I struggled with
          <span className="block text-xs text-text-muted">
            Topics your recorded weaknesses are about get more time. You can change or remove any of
            it.
          </span>
        </span>
      </label>

      <FormField label="Be ready by" htmlFor="plan-date" hint="Optional.">
        <Input id="plan-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}
