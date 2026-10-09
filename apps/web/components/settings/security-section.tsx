'use client';

import * as React from 'react';
import { passwordProblem } from '@coldprep/shared';
import { authClient, authErrorMessage, useSession } from '@/lib/auth-client';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TwoFactorSetup } from './two-factor-setup';
import { toast } from '@/components/shared/toaster';

/**
 * UI §30 → Profile, security half. SRS §8.2: password change and optional MFA.
 *
 * Changing a password signs out every other session, which is the behaviour
 * someone changing it *because* they are worried actually wants.
 */
export function SecuritySection(): React.ReactElement {
  const { data: session, refetch } = useSession();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [revoking, setRevoking] = React.useState(false);

  async function revokeOthers(): Promise<void> {
    setRevoking(true);
    const result = await authClient.revokeOtherSessions();
    setRevoking(false);
    if (result.error) toast.error('That did not work. Try again.');
    else toast.success('Every other browser and device is signed out.');
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    const form = new FormData(event.currentTarget);
    const current = String(form.get('current') ?? '');
    const next = String(form.get('next') ?? '');

    const problem = passwordProblem(next, { email: session?.user.email, name: session?.user.name });
    if (problem) {
      setError(problem);
      return;
    }

    setPending(true);
    const result = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      // The point of changing a password is usually that someone else might
      // have it. Leaving other sessions alive would defeat that.
      revokeOtherSessions: true,
    });
    setPending(false);

    if (result.error) {
      setError(authErrorMessage(result.error.code, 'That current password is not right.'));
      return;
    }

    setOpen(false);
    toast.success('Password changed. Other sessions signed out.');
    await refetch();
  }

  return (
    <Section title="Security" iconName="ShieldCheck">
      <SectionRow className="flex-col items-stretch gap-3">
        <div className="flex items-start gap-4">
          <div className="flex flex-1 flex-col gap-0.5">
            <span className="text-[13px] font-medium text-text">Password</span>
            <span className="text-xs text-text-secondary">
              Changing it signs out everywhere else.
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setOpen((value) => !value)}>
            {open ? 'Cancel' : 'Change'}
          </Button>
        </div>

        {open ? (
          <form onSubmit={changePassword} className="flex max-w-sm flex-col gap-3 pt-1">
            {error ? (
              <p role="alert" className="text-xs text-tone-danger">
                {error}
              </p>
            ) : null}
            <Input
              name="current"
              type="password"
              placeholder="Current password"
              autoComplete="current-password"
              required
              aria-label="Current password"
            />
            <Input
              name="next"
              type="password"
              placeholder="New password"
              autoComplete="new-password"
              minLength={8}
              required
              aria-label="New password"
            />
            <Button type="submit" variant="primary" size="sm" disabled={pending}>
              {pending ? 'Saving...' : 'Change password'}
            </Button>
          </form>
        ) : null}
      </SectionRow>

      <TwoFactorSetup />

      <SectionRow className="items-start">
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-[13px] font-medium text-text">Signed in elsewhere</span>
          <span className="text-xs leading-relaxed text-text-secondary">
            Sign out every other browser and device, keeping this one. Do it after using a shared
            computer, or if you think someone else has your password.
          </span>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={revoking}
          onClick={() => void revokeOthers()}
        >
          {revoking ? 'Signing out…' : 'Sign out others'}
        </Button>
      </SectionRow>
    </Section>
  );
}
