'use client';

import * as React from 'react';
import { Textarea } from '@/components/ui/input';
import { FormField } from '@/components/shared/form-dialog';

export const GUIDANCE_MAX = 600;

/**
 * "What should this email focus on?" (FR-024). Optional, in the student's own words: the
 * kind of role they want, a date they are free from, how it should sound, what to ask for.
 * What they write here is theirs, so a date or a figure in it may appear in the email; it
 * still cannot make a claim about the company or the recipient that nothing supports.
 */
export function GuidanceField({
  id,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <FormField
      label="What should it focus on? (optional)"
      htmlFor={id}
      hint={`${value.length}/${GUIDANCE_MAX}. In your own words: the role you want, when you are free, how it should sound, what to ask for.`}
    >
      <Textarea
        id={id}
        rows={3}
        maxLength={GUIDANCE_MAX}
        disabled={disabled}
        placeholder="I am looking for a summer 2027 internship. Keep it short and friendly, and ask for a 15-minute call."
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </FormField>
  );
}
