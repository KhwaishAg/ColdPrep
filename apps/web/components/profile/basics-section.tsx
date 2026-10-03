'use client';

import * as React from 'react';
import { updateProfileSchema } from '@coldprep/shared';
import { Section } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { FormField } from '@/components/shared/form-dialog';
import { SkeletonRows } from '@/components/shared/skeleton';
import { apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { toast } from '@/components/shared/toaster';
import type { ProfileData } from './types';

/**
 * UI §44 step 1 and the top of the profile: college, degree, branch, graduation
 * year, CGPA and what the student is aiming at. The same form serves onboarding
 * and the profile page, so there is one definition of "about you".
 */
export function BasicsForm({
  profile,
  onSaved,
  submitLabel = 'Save',
  compact = false,
}: {
  profile: ProfileData;
  onSaved: () => void;
  submitLabel?: string;
  /** Onboarding shows only the fields UI §44 names. */
  compact?: boolean;
}): React.ReactElement {
  const f = useEntityForm({
    schema: updateProfileSchema,
    defaults: {
      college: profile.college ?? '',
      degree: profile.degree ?? '',
      branch: profile.branch ?? '',
      graduationYear: profile.graduationYear ? String(profile.graduationYear) : '',
      cgpa: profile.cgpa ?? '',
      cgpaScale: profile.cgpaScale ?? '10',
      activeBacklogs: String(profile.activeBacklogs ?? 0),
      targetEmployment: profile.targetEmployment ?? 'BOTH',
      headline: profile.headline ?? '',
      summary: profile.summary ?? '',
      githubUrl: profile.githubUrl ?? '',
      linkedinUrl: profile.linkedinUrl ?? '',
    },
    build: (v) => {
      const out: Record<string, unknown> = {
        college: v.college,
        degree: v.degree,
        branch: v.branch,
        targetEmployment: v.targetEmployment,
      };
      if (v.graduationYear) out.graduationYear = v.graduationYear;
      if (v.cgpa) out.cgpa = v.cgpa;
      if (v.cgpaScale) out.cgpaScale = v.cgpaScale;
      if (v.activeBacklogs !== undefined && v.activeBacklogs !== '')
        out.activeBacklogs = v.activeBacklogs;
      if (!compact)
        Object.assign(out, {
          headline: v.headline,
          summary: v.summary,
          githubUrl: v.githubUrl,
          linkedinUrl: v.linkedinUrl,
        });
      return out;
    },
    onSave: (value) => apiSend('PATCH', '/me/profile', value),
    onDone: () => {
      toast.success('Profile saved');
      onSaved();
    },
  });

  return (
    <form onSubmit={f.submit} className="flex flex-col gap-4">
      {f.formError ? (
        <p
          role="alert"
          className="rounded-control border border-tone-danger/25 bg-tone-danger-surface px-3 py-2 text-xs text-tone-danger"
        >
          {f.formError}
        </p>
      ) : null}

      <FormField label="College" htmlFor="b-college" error={f.errors.college?.message}>
        <Input id="b-college" autoComplete="organization" {...f.register('college')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Degree" htmlFor="b-degree" error={f.errors.degree?.message}>
          <Input id="b-degree" placeholder="B.Tech" {...f.register('degree')} />
        </FormField>
        <FormField label="Branch" htmlFor="b-branch" error={f.errors.branch?.message}>
          <Input id="b-branch" placeholder="Computer Science" {...f.register('branch')} />
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField
          label="Graduation year"
          htmlFor="b-year"
          error={f.errors.graduationYear?.message}
        >
          <Input id="b-year" inputMode="numeric" {...f.register('graduationYear')} />
        </FormField>
        <FormField label="CGPA" htmlFor="b-cgpa" error={f.errors.cgpa?.message}>
          <Input id="b-cgpa" inputMode="decimal" {...f.register('cgpa')} />
        </FormField>
        <FormField
          label="Out of"
          htmlFor="b-scale"
          hint="Usually 10 or 4."
          error={f.errors.cgpaScale?.message}
        >
          <Input id="b-scale" inputMode="decimal" {...f.register('cgpaScale')} />
        </FormField>
      </div>
      <FormField
        label="Active backlogs"
        htmlFor="b-backlogs"
        hint="Campus eligibility rules check this."
        error={f.errors.activeBacklogs?.message}
      >
        <Input
          id="b-backlogs"
          inputMode="numeric"
          className="max-w-32"
          {...f.register('activeBacklogs')}
        />
      </FormField>

      {compact ? null : (
        <>
          <FormField label="One-line headline" htmlFor="b-head" error={f.errors.headline?.message}>
            <Input
              id="b-head"
              placeholder="Final-year CSE student building backend systems"
              {...f.register('headline')}
            />
          </FormField>
          <FormField
            label="About you"
            htmlFor="b-sum"
            hint="Drafted emails may use this, so keep it factual."
            error={f.errors.summary?.message}
          >
            <Textarea id="b-sum" {...f.register('summary')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="GitHub" htmlFor="b-gh" error={f.errors.githubUrl?.message}>
              <Input id="b-gh" placeholder="https://github.com/you" {...f.register('githubUrl')} />
            </FormField>
            <FormField
              label="LinkedIn"
              htmlFor="b-li"
              hint="A link you paste. ColdPrep never reads LinkedIn."
              error={f.errors.linkedinUrl?.message}
            >
              <Input id="b-li" {...f.register('linkedinUrl')} />
            </FormField>
          </div>
        </>
      )}

      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={f.pending}>
          {f.pending ? 'Saving...' : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function BasicsSection({
  profile,
  loading,
  onSaved,
}: {
  profile: ProfileData | null;
  loading: boolean;
  onSaved: () => void;
}): React.ReactElement {
  return (
    <Section
      title="About you"
      iconName="GraduationCap"
      description="The basics eligibility rules and fit scoring read from."
    >
      {loading || !profile ? (
        <SkeletonRows rows={3} withAvatar={false} />
      ) : (
        <div className="p-4">
          <BasicsForm profile={profile} onSaved={onSaved} />
        </div>
      )}
    </Section>
  );
}
