'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ColdPrepMark } from '@/components/navigation/brand';

/**
 * The shared frame for sign in, sign up and password recovery (SRS §17).
 *
 * Deliberately plain: one card, one job, no marketing. A student lands here
 * either at the start of their season or because they are locked out, and
 * neither moment wants a hero section.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}): React.ReactElement {
  return (
    <main className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <ColdPrepMark className="size-5 text-primary" />
          <span className="text-[15px] font-semibold tracking-tight text-text">ColdPrep</span>
        </div>

        <div className="rounded-card border border-border bg-surface p-6">
          <h1 className="mb-1 text-base font-semibold">{title}</h1>
          <p className="mb-5 text-[13px] leading-relaxed text-text-secondary">{subtitle}</p>
          {children}
        </div>

        {footer ? (
          <p className="mt-4 text-center text-[13px] text-text-secondary">{footer}</p>
        ) : null}
      </div>
    </main>
  );
}

/** A labelled field. The label is a real `<label>`, not a placeholder (UI §46). */
export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  htmlFor: string;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-text">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-tone-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  ...props
}: React.ComponentProps<'input'> & {
  label: string;
  hint?: string;
  error?: string;
}): React.ReactElement {
  const id = React.useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <Input id={id} aria-invalid={error ? true : undefined} {...props} />
    </Field>
  );
}

/**
 * A failure that applies to the whole form.
 *
 * `role="alert"` so a screen reader announces it without the student having to
 * go looking for what changed.
 */
export function FormError({ message }: { message: string | null }): React.ReactElement | null {
  if (!message) return null;
  return (
    <p
      role="alert"
      className={cn(
        'rounded-control border border-tone-danger/25 bg-tone-danger-surface',
        'px-3 py-2 text-xs leading-relaxed text-tone-danger',
      )}
    >
      {message}
    </p>
  );
}

export function SubmitButton({
  pending,
  children,
  pendingLabel,
}: {
  pending: boolean;
  children: React.ReactNode;
  pendingLabel: string;
}): React.ReactElement {
  return (
    <Button type="submit" variant="primary" className="w-full" disabled={pending}>
      {pending ? pendingLabel : children}
    </Button>
  );
}
