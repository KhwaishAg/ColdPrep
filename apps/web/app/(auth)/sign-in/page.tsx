'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { authErrorMessage, signIn } from '@/lib/auth-client';
import { AuthShell, FormError, SubmitButton, TextField } from '@/components/auth/auth-form';

/**
 * Sign in (FR-001, SRS §17).
 *
 * Two-factor is handled inline rather than on a second screen: when the account
 * has it enabled the server answers with `twoFactorRedirect` and this form
 * swaps to the code field, keeping the flow in one place.
 */
export default function SignInPage(): React.ReactElement {
  // `useSearchParams` opts the page out of static rendering unless it sits under
  // a Suspense boundary; without this the production build fails to prerender it.
  return (
    <React.Suspense fallback={null}>
      <SignInForm />
    </React.Suspense>
  );
}

function SignInForm(): React.ReactElement {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') ?? '/dashboard';

  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [needsCode, setNeedsCode] = React.useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await signIn.email({
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
    });

    setPending(false);

    if (result.error) {
      setError(authErrorMessage(result.error.code, result.error.message));
      return;
    }

    // The account has two-factor on; the session is not issued until the code
    // is verified.
    if ((result.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
      setNeedsCode(true);
      return;
    }

    router.push(next);
    router.refresh();
  }

  if (needsCode) {
    return <TwoFactorStep next={next} />;
  }

  return (
    <AuthShell
      title="Sign in"
      subtitle="Pick up where your placement season left off."
      footer={
        <>
          New here?{' '}
          <Link href="/sign-up" className="font-medium text-link underline underline-offset-2">
            Create an account
          </Link>
        </>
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

        <div className="flex flex-col gap-1.5">
          <TextField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Link
            href="/forgot-password"
            className="self-end text-xs text-text-secondary hover:text-text"
          >
            Forgot your password?
          </Link>
        </div>

        <SubmitButton pending={pending} pendingLabel="Signing in...">
          Sign in
        </SubmitButton>
      </form>
    </AuthShell>
  );
}

/** SRS §8.2 optional MFA, as the second half of sign-in. */
function TwoFactorStep({ next }: { next: string }): React.ReactElement {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);

    const code = String(new FormData(event.currentTarget).get('code') ?? '');
    const { twoFactor } = await import('@/lib/auth-client');
    const result = await twoFactor.verifyTotp({ code });

    setPending(false);

    if (result.error) {
      setError(authErrorMessage(result.error.code, 'That code is not right. Try the next one.'));
      return;
    }

    router.push(next);
    router.refresh();
  }

  return (
    <AuthShell
      title="One more step"
      subtitle="Enter the six-digit code from your authenticator app."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={error} />
        <TextField
          label="Authentication code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          required
          autoFocus
          placeholder="123456"
          className="tabular tracking-[0.3em]"
        />
        <SubmitButton pending={pending} pendingLabel="Checking...">
          Verify
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
