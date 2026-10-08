'use client';

import * as React from 'react';
import { apiSend } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/shared/form-dialog';

/** Who an email is to, typed in: a name, an address, and optionally what they do there. */
export interface NewRecipient {
  name: string;
  email: string;
  role: string;
}

export const EMPTY_RECIPIENT: NewRecipient = { name: '', email: '', role: '' };

const SIMPLE_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is wrong with it, in a sentence, or null when it can be added. */
export function recipientProblem(value: NewRecipient): string | null {
  if (!value.name.trim()) return 'Add their name, so the email can greet them.';
  if (!SIMPLE_ADDRESS.test(value.email.trim()))
    return 'Add their email address, like name@company.com.';
  return null;
}

/** Saves them as a contact at the company, so they can be written to again. */
export async function addRecipient(companyId: string, value: NewRecipient): Promise<string> {
  const contact = await apiSend<{ id: string }>('POST', `/companies/${companyId}/contacts`, {
    name: value.name.trim(),
    email: value.email.trim(),
    ...(value.role.trim() ? { role: value.role.trim() } : {}),
  });
  return contact.id;
}

/**
 * The fields for a person who is not a contact yet (FR-024). The address is asked for here,
 * where the email is being written, because a send needs it and nothing is guessed.
 */
export function NewRecipientFields({
  idPrefix,
  value,
  onChange,
  disabled = false,
}: {
  idPrefix: string;
  value: NewRecipient;
  onChange: (value: NewRecipient) => void;
  disabled?: boolean;
}): React.ReactElement {
  const set = (patch: Partial<NewRecipient>): void => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-3">
      <FormField label="Their name" htmlFor={`${idPrefix}-name`}>
        <Input
          id={`${idPrefix}-name`}
          autoComplete="off"
          value={value.name}
          disabled={disabled}
          onChange={(e) => set({ name: e.target.value })}
        />
      </FormField>
      <FormField
        label="Their email address"
        htmlFor={`${idPrefix}-email`}
        hint="Where the email will be sent. Check it twice: a wrong address goes to someone else."
      >
        <Input
          id={`${idPrefix}-email`}
          type="email"
          autoComplete="off"
          value={value.email}
          disabled={disabled}
          onChange={(e) => set({ email: e.target.value })}
        />
      </FormField>
      <FormField label="What they do there (optional)" htmlFor={`${idPrefix}-role`}>
        <Input
          id={`${idPrefix}-role`}
          autoComplete="off"
          placeholder="Engineering Manager"
          value={value.role}
          disabled={disabled}
          onChange={(e) => set({ role: e.target.value })}
        />
      </FormField>
    </div>
  );
}
