'use client';

import * as React from 'react';
import { CAMPUS_EVENT_LABELS, CAMPUS_EVENT_TYPES, processStageSchema } from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';
import { selectClass } from './rule-fields';

/**
 * Adds a stage to a drive's process (FR-010). Drives start with PPT, assessment,
 * technical and HR; some add a group discussion or a managerial round.
 */
export function AddStageDialog({
  driveId,
  open,
  onOpenChange,
  onSaved,
}: {
  driveId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  return open ? <Form driveId={driveId} onOpenChange={onOpenChange} onSaved={onSaved} /> : null;
}

function Form({
  driveId,
  onOpenChange,
  onSaved,
}: {
  driveId: string;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const f = useEntityForm({
    schema: processStageSchema,
    defaults: { name: '', kind: 'GROUP_DISCUSSION' },
    build: (v) => ({ ...v }),
    onSave: (value) => apiSend('POST', `/campus/drives/${driveId}/stages`, value),
    onDone: () => {
      toast.success('Stage added');
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Add a stage"
      description="A round this company runs that is not already listed. It goes at the end."
      submitLabel="Add stage"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Name" htmlFor="as-name" error={f.errors.name?.message}>
        <Input id="as-name" autoFocus placeholder="Group discussion" {...f.register('name')} />
      </FormField>
      <FormField
        label="Kind"
        htmlFor="as-kind"
        hint="Decides which stage the application moves to."
      >
        <select id="as-kind" className={selectClass} {...f.register('kind')}>
          {CAMPUS_EVENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {CAMPUS_EVENT_LABELS[t].label}
            </option>
          ))}
        </select>
      </FormField>
    </FormDialog>
  );
}
