'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { authErrorMessage, signUp } from '@/lib/auth-client';
import { AuthShell, FormError, SubmitButton, TextField } from '@/components/auth/auth-form';

/** Create an account (FR-001). Onboarding follows in step 1.2 (UI §44). */
export default function SignUpPage(): React.ReactElement {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');

    // Checked here as well as on the server so the student gets the answer
    // without a round trip; the server rule is the one that counts.
    if (password.length < 8) {
      setPending(false);
      setError('Use at least 8 characters. Length matters more than symbols.');
      return;
    }

    const result = await signUp.email({
      email: String(form.get('email') ?? ''),
      password,
      name: String(form.get('name') ?? '').trim(),
    });

    setPending(false);

    if (result.error) {
      setError(authErrorMessage(result.error.code, result.error.message));
      return;
    }

    // UI §44: a new student sees onboarding, not an empty dashboard.
    router.push('/onboarding');
    router.refresh();
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="One place for campus drives, outreach, interviews and what you learn from them."
      footer={
        <>
          Already have one?{' '}
          <Link href="/sign-in" className="font-medium text-link underline underline-offset-2">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={error} />

        <TextField
          label="Your name"
          name="name"
          autoComplete="name"
          required
          autoFocus
          placeholder="Khwaish Agarwal"
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@college.edu"
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          hint="At least 8 characters. A short phrase beats a clever word."
        />

        <SubmitButton pending={pending} pendingLabel="Creating your account...">
          Create account
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
