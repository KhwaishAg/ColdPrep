'use client';

import * as React from 'react';
import { eligibilityRuleSchema, type RuleConfigShape } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { FormDialog } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';
import { draftFromRule, emptyDraft, ruleFromDraft, type RuleDraft } from './rule-draft';
import { RuleFields } from './rule-fields';
import type { RuleRow } from './types';

export interface RuleDialogTarget {
  driveId: string;
  /** Present when editing; absent when adding. */
  rule?: RuleRow;
}

/** Adds or edits one eligibility rule on a drive (FR-011). */
export function RuleDialog({
  target,
  onOpenChange,
  onSaved,
}: {
  target: RuleDialogTarget | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement | null {
  return target ? <Form target={target} onOpenChange={onOpenChange} onSaved={onSaved} /> : null;
}

function Form({
  target,
  onOpenChange,
  onSaved,
}: {
  target: RuleDialogTarget;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): React.ReactElement {
  const editing = target.rule;
  const [draft, setDraft] = React.useState<RuleDraft>(() =>
    editing ? draftFromRule(editing.type, editing.config as RuleConfigShape) : emptyDraft(),
  );
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function save(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    const parsed = eligibilityRuleSchema.safeParse(ruleFromDraft(draft));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'That rule needs another look.');
      return;
    }
    setPending(true);
    try {
      if (editing) await apiSend('PATCH', `/campus/rules/${editing.id}`, parsed.data);
      else await apiSend('POST', `/campus/drives/${target.driveId}/rules`, parsed.data);
      toast.success(editing ? 'Rule updated' : 'Rule added');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not save. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit rule' : 'Add an eligibility rule'}
      description="Checked against your profile every time you open the drive."
      submitLabel={editing ? 'Save' : 'Add rule'}
      onSubmit={(e) => void save(e)}
      pending={pending}
      error={error}
    >
      <RuleFields draft={draft} onChange={setDraft} label="Rule" idPrefix="rd" autoFocus />
    </FormDialog>
  );
}
