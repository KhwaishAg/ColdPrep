'use client';

import * as React from 'react';
import Link from 'next/link';
import { authClient } from '@/lib/auth-client';
import { AuthShell, FormError, SubmitButton, TextField } from '@/components/auth/auth-form';

/**
 * Account recovery, first half (FR-001).
 *
 * The confirmation is deliberately the same whether or not the address has an
 * account. Saying "no account with that email" turns this form into a way to
 * find out who is registered.
 */
export default function ForgotPasswordPage(): React.ReactElement {
  const [pending, setPending] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);

    const email = String(new FormData(event.currentTarget).get('email') ?? '');

    const result = await authClient.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });

    setPending(false);

    if (result.error) {
      setError('Could not send that just now. Try again in a moment.');
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <AuthShell
        title="Check your email"
        subtitle="If that address has an account, a reset link is on its way. The link works once and expires in an hour."
        footer={
          <Link href="/sign-in" className="font-medium text-link underline underline-offset-2">
            Back to sign in
          </Link>
        }
      >
        <p className="text-[13px] leading-relaxed text-text-secondary">
          Nothing arrived? Check spam, then try again — the address has to match the one you signed
          up with.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="We will email you a link to set a new one."
      footer={
        <Link href="/sign-in" className="font-medium text-link underline underline-offset-2">
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={error} />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          autoFocus
          placeholder="you@college.edu"
        />
        <SubmitButton pending={pending} pendingLabel="Sending...">
          Send reset link
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
