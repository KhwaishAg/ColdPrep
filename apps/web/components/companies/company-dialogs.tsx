'use client';

import * as React from 'react';
import { companySchema, contactSchema } from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';

export interface CompanyEditable {
  id: string;
  name: string;
  domain: string | null;
  industry: string | null;
  headquarters: string | null;
  description: string | null;
}

export interface ContactEditable {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  notes?: string | null;
}

interface BaseProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

// ---- company -----------------------------------------------------------------

export function EditCompanyDialog({
  company,
  ...props
}: BaseProps & { company: CompanyEditable }): React.ReactElement | null {
  return props.open ? <CompanyForm key={company.id} company={company} {...props} /> : null;
}

function CompanyForm({
  company,
  onOpenChange,
  onSaved,
}: BaseProps & { company: CompanyEditable }): React.ReactElement {
  const f = useEntityForm({
    schema: companySchema,
    defaults: {
      name: company.name,
      domain: company.domain ?? '',
      industry: company.industry ?? '',
      headquarters: company.headquarters ?? '',
      description: company.description ?? '',
    },
    build: (v) => ({ ...v }),
    onSave: (value) => apiSend('PUT', `/companies/${company.id}`, value),
    onDone: () => {
      toast.success('Company updated');
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Edit company"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Name" htmlFor="ce-name" error={f.errors.name?.message}>
        <Input id="ce-name" autoFocus {...f.register('name')} />
      </FormField>
      <FormField label="Website" htmlFor="ce-domain" error={f.errors.domain?.message}>
        <Input id="ce-domain" placeholder="stripe.com" {...f.register('domain')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Industry" htmlFor="ce-ind" error={f.errors.industry?.message}>
          <Input id="ce-ind" {...f.register('industry')} />
        </FormField>
        <FormField label="Headquarters" htmlFor="ce-hq" error={f.errors.headquarters?.message}>
          <Input id="ce-hq" {...f.register('headquarters')} />
        </FormField>
      </div>
      <FormField label="Notes" htmlFor="ce-desc" error={f.errors.description?.message}>
        <Textarea id="ce-desc" {...f.register('description')} />
      </FormField>
    </FormDialog>
  );
}

// ---- contact -----------------------------------------------------------------

export function ContactDialog({
  companyId,
  editing,
  ...props
}: BaseProps & { companyId: string; editing: ContactEditable | null }): React.ReactElement | null {
  return props.open ? (
    <ContactForm key={editing?.id ?? 'new'} companyId={companyId} editing={editing} {...props} />
  ) : null;
}

function ContactForm({
  companyId,
  editing,
  onOpenChange,
  onSaved,
}: BaseProps & { companyId: string; editing: ContactEditable | null }): React.ReactElement {
  const f = useEntityForm({
    schema: contactSchema,
    defaults: {
      name: editing?.name ?? '',
      role: editing?.role ?? '',
      email: editing?.email ?? '',
      notes: editing?.notes ?? '',
    },
    build: (v) => ({ ...v }),
    onSave: (value) =>
      editing
        ? apiSend('PUT', `/contacts/${editing.id}`, value)
        : apiSend('POST', `/companies/${companyId}/contacts`, value),
    onDone: () => {
      toast.success(editing ? 'Contact updated' : 'Contact added');
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit contact' : 'Add a contact'}
      description="Someone you have spoken to, or plan to write to."
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Name" htmlFor="ct-name" error={f.errors.name?.message}>
        <Input id="ct-name" autoFocus {...f.register('name')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Role" htmlFor="ct-role" error={f.errors.role?.message}>
          <Input id="ct-role" placeholder="University recruiter" {...f.register('role')} />
        </FormField>
        <FormField label="Email" htmlFor="ct-email" error={f.errors.email?.message}>
          <Input id="ct-email" type="email" {...f.register('email')} />
        </FormField>
      </div>
      <FormField label="Notes" htmlFor="ct-notes" error={f.errors.notes?.message}>
        <Textarea id="ct-notes" {...f.register('notes')} />
      </FormField>
    </FormDialog>
  );
}
