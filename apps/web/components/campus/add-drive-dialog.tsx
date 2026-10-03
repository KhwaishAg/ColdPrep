'use client';

import * as React from 'react';
import { OPPORTUNITY_TYPES, createDriveSchema, humanise } from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';
import type { CompanyListRow } from '@/components/applications/types';
import { ruleFromDraft, type RuleDraft } from './rule-draft';
import { RuleListEditor, selectClass } from './rule-fields';

/**
 * "Add a drive" (FR-010): the company, the role, when, what it pays, and the
 * eligibility rules, in one form. The server also creates the on-campus
 * application and the default process stages, so the student fills in one
 * dialog and lands on a complete record (NFR-011).
 */
export function AddDriveDialog({
  open,
  onOpenChange,
  companies,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: CompanyListRow[];
  onCreated: () => void;
}): React.ReactElement | null {
  return open ? (
    <Form onOpenChange={onOpenChange} companies={companies} onCreated={onCreated} />
  ) : null;
}

function Form({
  onOpenChange,
  companies,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  companies: CompanyListRow[];
  onCreated: () => void;
}): React.ReactElement {
  const [rules, setRules] = React.useState<RuleDraft[]>([]);

  const f = useEntityForm({
    schema: createDriveSchema,
    defaults: {
      companyName: '',
      domain: '',
      role: '',
      type: 'FULL_TIME',
      driveDate: '',
      locationText: '',
      compensationText: '',
      noticeText: '',
    },
    build: (v) => ({ ...v, rules: rules.map(ruleFromDraft) }),
    onSave: (value) => apiSend('POST', '/campus/drives', value),
    onDone: () => {
      toast.success('Drive added');
      onCreated();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      wide
      onOpenChange={onOpenChange}
      title="Add a campus drive"
      description="A company visiting your campus. Eligibility is checked against your profile."
      submitLabel="Add drive"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Company" htmlFor="d-company" error={f.errors.companyName?.message}>
          <Input
            id="d-company"
            list="d-known-companies"
            autoFocus
            autoComplete="off"
            {...f.register('companyName')}
          />
          <datalist id="d-known-companies">
            {companies.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </FormField>
        <FormField
          label="Website"
          htmlFor="d-domain"
          hint="Optional. Reuses a company you already track."
          error={f.errors.domain?.message}
        >
          <Input id="d-domain" placeholder="epsilon.com" {...f.register('domain')} />
        </FormField>
      </div>

      <FormField label="Role" htmlFor="d-role" error={f.errors.role?.message}>
        <Input id="d-role" placeholder="Associate software engineer" {...f.register('role')} />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Type" htmlFor="d-type">
          <select id="d-type" className={selectClass} {...f.register('type')}>
            {OPPORTUNITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {humanise(t)}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Drive date" htmlFor="d-date" error={f.errors.driveDate?.message}>
          <Input id="d-date" type="date" {...f.register('driveDate')} />
        </FormField>
        <FormField label="Compensation" htmlFor="d-pay" hint="As the notice states it.">
          <Input id="d-pay" placeholder="9 LPA" {...f.register('compensationText')} />
        </FormField>
      </div>

      <FormField label="Where" htmlFor="d-where">
        <Input
          id="d-where"
          placeholder="Seminar hall, or a meeting link"
          {...f.register('locationText')}
        />
      </FormField>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-[13px] font-medium text-text">Eligibility rules</legend>
        <p className="text-xs text-text-muted">
          From the placement notice. A drive with no rules is shown as “No rules set”, not as
          eligible.
        </p>
        <RuleListEditor drafts={rules} onChange={setRules} />
        {f.errors.rules?.message ? (
          <p className="text-xs text-tone-danger" role="alert">
            {String(f.errors.rules.message)}
          </p>
        ) : null}
      </fieldset>

      <FormField
        label="Placement notice"
        htmlFor="d-notice"
        hint="Optional. Paste it here to keep it with the drive. It is only stored, never acted on."
      >
        <Textarea id="d-notice" rows={3} {...f.register('noticeText')} />
      </FormField>
    </FormDialog>
  );
}
