'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { DELETE_CONFIRMATION } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { signOut } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Section, SectionRow } from '@/components/layout/section';
import { FormField } from '@/components/shared/form-dialog';

const CONSEQUENCES = [
  'Your account, profile, resumes, companies, applications, emails, tasks, preparation and Placement Memory are removed, and cannot be brought back.',
  'Gmail and calendar access is withdrawn at Google. Where a provider cannot be told to withdraw it, you can remove ColdPrep from that account’s own security settings.',
  'Anything scheduled, such as follow-ups and reminders, is cancelled. Nothing more is sent.',
  'Emails you already sent stay in the recipients’ inboxes, because they are theirs.',
];

/**
 * UI §30 → Delete Account (SRS 8.2, NFR-008). Says what happens before asking for anything, points
 * at the export first, and then needs the password again and the words typed out, so it is never
 * a stray click. Afterwards the student is signed out everywhere and the removal runs in the
 * background.
 */
export function DeleteAccountSection(): React.ReactElement {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [password, setPassword] = React.useState('');
  const [phrase, setPhrase] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const ready = password.length > 0 && phrase.trim().toLowerCase() === DELETE_CONFIRMATION;

  async function remove(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!ready) return;
    setPending(true);
    setError(null);
    try {
      await apiSend('POST', '/me/privacy/delete-account', { password, confirmation: phrase });
      // Signed out everywhere on the server by now. This browser still holds the old cookie, which
      // would send it back into the app, so it is cleared here before going to the sign-in page.
      await signOut().catch(() => undefined);
      router.replace('/sign-in');
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not work. Try again.');
      setPending(false);
    }
  }

  return (
    <Section
      title="Delete Account"
      iconName="XCircle"
      description="Delete your account and everything in it. This cannot be undone."
    >
      <SectionRow className="flex-col items-stretch gap-3">
        <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-text-secondary">
          {CONSEQUENCES.map((line) => (
            <li key={line} className="flex gap-2">
              <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-text-muted" />
              {line}
            </li>
          ))}
        </ul>
        <p className="text-xs text-text-secondary">
          If you might want your data, use Data Export above first. It is removed with the account.
        </p>
        {open ? (
          <form onSubmit={(e) => void remove(e)} className="flex max-w-sm flex-col gap-3 pt-1">
            {error ? (
              <p role="alert" className="text-xs text-tone-danger">
                {error}
              </p>
            ) : null}
            <FormField label="Your password" htmlFor="delete-password">
              <Input
                id="delete-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </FormField>
            <FormField label={`Type “${DELETE_CONFIRMATION}” to confirm`} htmlFor="delete-phrase">
              <Input
                id="delete-phrase"
                autoComplete="off"
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
              />
            </FormField>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" size="sm" disabled={!ready || pending}>
                {pending ? 'Deleting…' : 'Delete my account for good'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  setError(null);
                }}
              >
                Keep my account
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
              Delete my account…
            </Button>
          </div>
        )}
      </SectionRow>
    </Section>
  );
}
