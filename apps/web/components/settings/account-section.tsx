'use client';

import * as React from 'react';
import { authClient, useSession } from '@/lib/auth-client';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/shared/skeleton';
import { toast } from '@/components/shared/toaster';

/**
 * UI §30 → Profile.
 *
 * The *account*: name, email, and whether the address is verified. The
 * placement profile — education, skills, projects, experience — is a different
 * thing entirely and lives on its own screen from step 1.2.
 */
export function AccountSection(): React.ReactElement {
  const { data: session, isPending, refetch } = useSession();
  const [saving, setSaving] = React.useState(false);

  /*
   * The field shows the student's edit if they have made one, and the saved
   * value otherwise. Deriving it beats copying the loaded name into state in
   * an effect: there is no render where the input is empty, and nothing can
   * overwrite what they are typing when the session refetches.
   */
  const [draft, setDraft] = React.useState<string | null>(null);
  const loadedName = session?.user?.name ?? '';
  const name = draft ?? loadedName;

  const dirty = Boolean(name.trim() && name.trim() !== loadedName);

  async function save(): Promise<void> {
    setSaving(true);
    const result = await authClient.updateUser({ name: name.trim() });
    setSaving(false);

    if (result.error) {
      toast.error('Could not save that. Try again.');
      return;
    }

    // Hand control back to the saved value, so a later refetch is reflected.
    setDraft(null);
    toast.success('Name updated');
    await refetch();
  }

  if (isPending) {
    return (
      <Section title="Profile" iconName="Users">
        <SectionRow>
          <Skeleton className="h-9 w-full" />
        </SectionRow>
      </Section>
    );
  }

  const user = session?.user;

  return (
    <Section
      title="Profile"
      iconName="Users"
      description="How you appear in ColdPrep. Your placement profile lives on its own screen."
    >
      <SectionRow className="items-start gap-4">
        <div className="flex w-full max-w-sm flex-col gap-1.5">
          <label htmlFor="account-name" className="text-[13px] font-medium text-text">
            Name
          </label>
          <Input
            id="account-name"
            value={name}
            onChange={(event) => setDraft(event.target.value)}
            autoComplete="name"
          />
        </div>
        <Button
          variant={dirty ? 'primary' : 'secondary'}
          size="sm"
          disabled={!dirty || saving}
          onClick={() => void save()}
          className="mt-6"
        >
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </SectionRow>

      <SectionRow className="items-start">
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-[13px] font-medium text-text">Email</span>
          <span className="text-xs text-text-secondary">{user?.email}</span>
        </div>
        {user?.emailVerified ? (
          <Badge tone="success">Verified</Badge>
        ) : (
          <Badge tone="warning">Not verified</Badge>
        )}
      </SectionRow>
    </Section>
  );
}
