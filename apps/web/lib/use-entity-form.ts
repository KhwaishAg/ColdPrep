'use client';

import * as React from 'react';
import { useForm, type UseFormRegister, type FieldErrors } from 'react-hook-form';
import type { ZodType } from 'zod';
import { ApiRequestError, fieldErrors } from './api';

/**
 * Add/edit form state for one profile entity.
 *
 * React Hook Form holds the raw string values (uncontrolled inputs, so typing
 * stays cheap); the shared Zod schema — the *same* one the API validates with —
 * decides what is acceptable. Converting the strings into the schema's shape
 * (splitting a list, parsing a number) is the caller's `build`, and is the only
 * thing that differs per entity.
 *
 * Server-side field errors from the API are mapped back onto the inputs, so a
 * rule only the server knows still lands next to the field it is about.
 */
export function useEntityForm<TOut>({
  schema,
  defaults,
  build,
  onSave,
  onDone,
}: {
  schema: ZodType<TOut>;
  defaults: Record<string, string>;
  build: (values: Record<string, string>) => unknown;
  onSave: (value: TOut) => Promise<unknown>;
  onDone: () => void;
}): {
  register: UseFormRegister<Record<string, string>>;
  errors: FieldErrors<Record<string, string>>;
  pending: boolean;
  formError: string | null;
  submit: (event: React.FormEvent<HTMLFormElement>) => void;
} {
  const form = useForm<Record<string, string>>({ defaultValues: defaults });
  const [pending, setPending] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const parsed = schema.safeParse(build(values));

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        form.setError(String(issue.path[0] ?? 'root'), { message: issue.message });
      }
      return;
    }

    setPending(true);
    try {
      await onSave(parsed.data);
      onDone();
    } catch (error) {
      const fields = fieldErrors(error);
      for (const [name, message] of Object.entries(fields)) form.setError(name, { message });
      // A 400 is "some fields are wrong", already shown beside each field. Anything
      // else (a 409 duplicate, say) has a specific sentence from the server, and
      // replacing it with a generic line would hide what actually happened.
      const fieldProblem =
        error instanceof ApiRequestError && error.status === 400 && Object.keys(fields).length > 0;
      setFormError(
        fieldProblem
          ? 'Some of those details need another look.'
          : error instanceof ApiRequestError
            ? error.message
            : 'That did not save. Try again.',
      );
    } finally {
      setPending(false);
    }
  });

  return {
    register: form.register,
    errors: form.formState.errors,
    pending,
    formError,
    submit: (event) => void submit(event),
  };
}

/** One list item per line (or comma), blanks dropped. */
export const splitList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);

export const joinList = (items: readonly string[] | null | undefined): string =>
  (items ?? []).join(', ');

export const dateOnly = (value: string | Date | null | undefined): string =>
  value ? new Date(value).toISOString().slice(0, 10) : '';
