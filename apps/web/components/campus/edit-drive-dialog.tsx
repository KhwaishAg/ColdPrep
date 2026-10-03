'use client';

import * as React from 'react';
import { OPPORTUNITY_TYPES, humanise, updateDriveSchema } from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { dateInputValue } from '@/lib/format';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';
import { selectClass } from './rule-fields';
import type { DriveDetail } from './types';

/** Edits a drive's details. Rules, events and results have their own controls. */
export function EditDriveDialog({
  drive,
  onOpenChange,
  onSaved,
}: {
  drive: DriveDetail | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  return drive ? <Form drive={drive} onOpenChange={onOpenChange} onSaved={onSaved} /> : null;
}

function Form({
  drive,
  onOpenChange,
  onSaved,
}: {
  drive: DriveDetail;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const f = useEntityForm({
    schema: updateDriveSchema,
    defaults: {
      role: drive.role,
      type: drive.type,
      driveDate: dateInputValue(drive.driveDate),
      registrationOpensAt: dateInputValue(drive.registrationOpensAt),
      registrationClosesAt: dateInputValue(drive.registrationClosesAt),
      locationText: drive.locationText ?? '',
      compensationText: drive.compensationText ?? '',
      bondText: drive.bondText ?? '',
      reference: drive.reference ?? '',
      noticeUrl: drive.noticeUrl ?? '',
      noticeText: drive.noticeText ?? '',
    },
    build: (v) => ({ ...v }),
    onSave: (value) => apiSend('PATCH', `/campus/drives/${drive.id}`, value),
    onDone: () => {
      toast.success('Drive updated');
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      wide
      onOpenChange={onOpenChange}
      title="Edit drive"
      submitLabel="Save"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Role" htmlFor="e-role" error={f.errors.role?.message}>
          <Input id="e-role" autoFocus {...f.register('role')} />
        </FormField>
        <FormField label="Type" htmlFor="e-type">
          <select id="e-type" className={selectClass} {...f.register('type')}>
            {OPPORTUNITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {humanise(t)}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Drive date" htmlFor="e-date" error={f.errors.driveDate?.message}>
          <Input id="e-date" type="date" {...f.register('driveDate')} />
        </FormField>
        <FormField label="Registration opens" htmlFor="e-reg-open">
          <Input id="e-reg-open" type="date" {...f.register('registrationOpensAt')} />
        </FormField>
        <FormField label="Registration closes" htmlFor="e-reg-close">
          <Input id="e-reg-close" type="date" {...f.register('registrationClosesAt')} />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Where" htmlFor="e-where">
          <Input id="e-where" {...f.register('locationText')} />
        </FormField>
        <FormField label="Compensation" htmlFor="e-pay">
          <Input id="e-pay" {...f.register('compensationText')} />
        </FormField>
        <FormField label="Bond or service agreement" htmlFor="e-bond">
          <Input id="e-bond" {...f.register('bondText')} />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Placement cell reference" htmlFor="e-ref">
          <Input id="e-ref" {...f.register('reference')} />
        </FormField>
        <FormField label="Notice link" htmlFor="e-url" error={f.errors.noticeUrl?.message}>
          <Input id="e-url" placeholder="https://" {...f.register('noticeUrl')} />
        </FormField>
      </div>

      <FormField label="Placement notice" htmlFor="e-notice" hint="Stored as text, never acted on.">
        <Textarea id="e-notice" rows={4} {...f.register('noticeText')} />
      </FormField>
    </FormDialog>
  );
}
