'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { authClient, authErrorMessage } from '@/lib/auth-client';
import { AuthShell, FormError, SubmitButton, TextField } from '@/components/auth/auth-form';

/**
 * Account recovery, second half (FR-001).
 *
 * The token arrives in the query string, which is why it is single-use and
 * short-lived on the server: anything in a URL ends up in history and
 * referrers.
 */
export default function ResetPasswordPage(): React.ReactElement {
  return (
    <React.Suspense
      fallback={
        <AuthShell title="Set a new password" subtitle="One moment...">
          <div />
        </AuthShell>
      }
    >
      <ResetPasswordForm />
    </React.Suspense>
  );
}

function ResetPasswordForm(): React.ReactElement {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token');

  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    const confirm = String(form.get('confirm') ?? '');

    if (password.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Those two do not match.');
      return;
    }
    if (!token) {
      setError('That link is missing its token. Ask for a new one.');
      return;
    }

    setPending(true);
    const result = await authClient.resetPassword({ newPassword: password, token });
    setPending(false);

    if (result.error) {
      setError(authErrorMessage(result.error.code, 'That link has expired. Ask for a new one.'));
      return;
    }
    setDone(true);
  }

  if (!token) {
    return (
      <AuthShell
        title="That link is incomplete"
        subtitle="Password reset links work once and expire after an hour."
        footer={
          <Link
            href="/forgot-password"
            className="font-medium text-link underline underline-offset-2"
          >
            Send a new link
          </Link>
        }
      >
        <div />
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell
        title="Password changed"
        subtitle="You can sign in with the new one now. Any other sessions have been signed out."
      >
        <button
          type="button"
          onClick={() => router.push('/sign-in')}
          className="w-full rounded-control bg-primary px-3.5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          Go to sign in
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose something you have not used here before."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={error} />
        <TextField
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          autoFocus
          hint="At least 8 characters."
        />
        <TextField
          label="Confirm new password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
        />
        <SubmitButton pending={pending} pendingLabel="Saving...">
          Change password
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
