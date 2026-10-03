'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check } from 'lucide-react';
import {
  TARGET_ROLE_CATEGORIES,
  humanise,
  type TargetEmploymentType,
  type TargetRoleCategory,
} from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Button } from '@/components/ui/button';
import { ColdPrepMark } from '@/components/navigation/brand';
import { BasicsForm } from '@/components/profile/basics-section';
import { ResumeImport } from '@/components/profile/resume-import';
import type { ProfileData, TargetRoleRow } from '@/components/profile/types';
import { SkeletonRows } from '@/components/shared/skeleton';

/**
 * First-time onboarding (UI §44): about you, targets, resume, connect.
 *
 * UI §44 says not to dump a new student straight onto the dashboard, and not to
 * overwhelm them — so it is four short steps, every one skippable except the
 * basics, with progress saved as they go. A refresh resumes where they were.
 */
const STEPS = ['About you', 'What you are after', 'Your resume', 'Connect your tools'] as const;

/** UI §44 step 2 names these five; the rest of the role list lives on the profile page. */
const ROLE_CHOICES: { value: TargetRoleCategory; label: string }[] = [
  { value: 'SOFTWARE', label: 'Software' },
  { value: 'AI_ML', label: 'AI / ML' },
  { value: 'DATA', label: 'Data' },
  { value: 'WEB', label: 'Web' },
  { value: 'OTHER', label: 'Other' },
];

const EMPLOYMENT: { value: TargetEmploymentType; label: string; hint: string }[] = [
  { value: 'INTERNSHIP', label: 'Internship', hint: 'A summer or semester role' },
  { value: 'FULL_TIME', label: 'Full-time', hint: 'A job after graduation' },
  { value: 'BOTH', label: 'Both', hint: 'Open to either' },
];

export function OnboardingFlow(): React.ReactElement {
  const router = useRouter();
  const profile = useApiResource<ProfileData>('/me/profile');
  const roles = useApiResource<TargetRoleRow[]>('/me/target-roles');
  const [step, setStep] = React.useState<number | null>(null);

  // Resume where they left off, once the profile has loaded.
  const savedStep = profile.data ? Math.min(Math.max(profile.data.onboardingStep, 1), 4) : null;
  const current = step ?? savedStep;

  async function go(next: number): Promise<void> {
    setStep(next);
    await apiSend('PUT', '/me/profile/onboarding', { step: next, completed: false }).catch(
      () => undefined,
    );
  }

  async function finish(): Promise<void> {
    await apiSend('PUT', '/me/profile/onboarding', { step: 4, completed: true });
    router.push('/dashboard?welcome=1');
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-xl flex-col px-4 py-8">
      <div className="mb-6 flex items-center gap-2">
        <ColdPrepMark className="size-5 text-primary" />
        <span className="text-[15px] font-semibold tracking-tight text-text">ColdPrep</span>
      </div>

      <Stepper current={current ?? 1} />

      <div className="mt-5 rounded-card border border-border bg-surface p-6">
        {!profile.data || current === null ? (
          <SkeletonRows rows={3} withAvatar={false} />
        ) : current === 1 ? (
          <>
            <Heading
              title="Tell us about yourself"
              body="Campus eligibility rules and fit scoring read from this, so it is worth getting right."
            />
            <BasicsForm
              profile={profile.data}
              compact
              submitLabel="Continue"
              onSaved={() => void go(2)}
            />
          </>
        ) : current === 2 ? (
          <TargetsStep
            profile={profile.data}
            existing={roles.data ?? []}
            onBack={() => void go(1)}
            onDone={() => void go(3)}
          />
        ) : current === 3 ? (
          <>
            <Heading
              title="Bring your profile with you"
              body="Upload a resume and check what is found. Nothing is saved until you say so. Or skip this and add things by hand later."
            />
            <ResumeImport heading={false} onImported={() => undefined} />
            <StepFooter onBack={() => void go(2)} onNext={() => void go(4)} nextLabel="Continue" />
          </>
        ) : (
          <>
            <Heading
              title="Connect your workflow"
              body="All optional. You can connect these later in Settings, and ColdPrep never sends anything without you confirming it first."
            />
            <div className="grid gap-2 sm:grid-cols-2">
              {['Gmail', 'Outlook', 'Google Calendar', 'Microsoft Calendar'].map((name) => (
                <Button
                  key={name}
                  variant="secondary"
                  disabled
                  title="Available in a later release"
                >
                  {name}
                  <span className="ml-auto text-[11px] font-normal text-text-muted">Soon</span>
                </Button>
              ))}
            </div>
            <div className="mt-6 flex items-center justify-between">
              <Button variant="ghost" size="sm" onClick={() => void go(3)}>
                Back
              </Button>
              <Button variant="primary" size="lg" onClick={() => void finish()}>
                Build my placement dashboard
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function Stepper({ current }: { current: number }): React.ReactElement {
  return (
    <ol className="flex items-center gap-2" aria-label="Progress">
      {STEPS.map((label, index) => {
        const n = index + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li
            key={label}
            className="flex flex-1 flex-col gap-1.5"
            aria-current={active ? 'step' : undefined}
          >
            <span
              className={cn(
                'transition-ui h-1 rounded-full',
                done || active ? 'bg-primary' : 'bg-surface-2',
              )}
            />
            <span
              className={cn(
                'flex items-center gap-1 text-[11px]',
                active ? 'font-medium text-text' : 'text-text-muted',
              )}
            >
              {done ? (
                <Check className="size-3 text-tone-success" aria-hidden />
              ) : (
                <span className="tabular">{n}</span>
              )}
              <span className="hidden sm:inline">{label}</span>
              <span className="sr-only sm:hidden">{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Heading({ title, body }: { title: string; body: string }): React.ReactElement {
  return (
    <div className="mb-5">
      <h1 className="text-lg">{title}</h1>
      <p className="mt-1 text-[13px] leading-relaxed text-text-secondary">{body}</p>
    </div>
  );
}

function StepFooter({
  onBack,
  onNext,
  nextLabel,
}: {
  onBack: () => void;
  onNext: () => void;
  nextLabel: string;
}): React.ReactElement {
  return (
    <div className="mt-6 flex items-center justify-between">
      <Button variant="ghost" size="sm" onClick={onBack}>
        Back
      </Button>
      <Button variant="primary" onClick={onNext}>
        {nextLabel}
      </Button>
    </div>
  );
}

function TargetsStep({
  profile,
  existing,
  onBack,
  onDone,
}: {
  profile: ProfileData;
  existing: TargetRoleRow[];
  onBack: () => void;
  onDone: () => void;
}): React.ReactElement {
  const [employment, setEmployment] = React.useState<TargetEmploymentType>(
    profile.targetEmployment ?? 'BOTH',
  );
  const [picked, setPicked] = React.useState<TargetRoleCategory[]>(existing.map((r) => r.category));
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const toggle = (value: TargetRoleCategory): void =>
    setPicked((list) =>
      list.includes(value) ? list.filter((v) => v !== value) : [...list, value],
    );

  async function save(): Promise<void> {
    setPending(true);
    setError(null);
    try {
      await apiSend('PATCH', '/me/profile', { targetEmployment: employment });
      const have = new Set(existing.map((r) => r.category));
      for (const category of picked) {
        if (!have.has(category)) {
          await apiSend('POST', '/me/target-roles', { title: humanise(category), category });
        }
      }
      onDone();
    } catch {
      setError('That did not save. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Heading
        title="What are you targeting?"
        body="This shapes which opportunities ColdPrep treats as a good match."
      />
      {error ? (
        <p role="alert" className="mb-3 text-xs text-tone-danger">
          {error}
        </p>
      ) : null}

      <fieldset className="mb-5">
        <legend className="mb-2 text-[13px] font-medium text-text">Looking for</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {EMPLOYMENT.map((o) => (
            <label
              key={o.value}
              className={cn(
                'transition-ui cursor-pointer rounded-control border px-3 py-2.5',
                employment === o.value
                  ? 'border-primary bg-accent-surface'
                  : 'border-border hover:bg-surface-hover',
              )}
            >
              <input
                type="radio"
                name="employment"
                value={o.value}
                checked={employment === o.value}
                onChange={() => setEmployment(o.value)}
                className="sr-only"
              />
              <span className="block text-[13px] font-medium text-text">{o.label}</span>
              <span className="block text-xs text-text-secondary">{o.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-text">
          Roles <span className="font-normal text-text-muted">— pick any</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {ROLE_CHOICES.filter((c) => TARGET_ROLE_CATEGORIES.includes(c.value)).map((c) => {
            const on = picked.includes(c.value);
            return (
              <button
                key={c.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(c.value)}
                className={cn(
                  'transition-ui flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-[13px]',
                  on
                    ? 'border-primary bg-accent-surface font-medium text-text'
                    : 'border-border text-text-secondary hover:bg-surface-hover',
                )}
              >
                {on ? <Check className="size-3.5 text-primary" aria-hidden /> : null}
                {c.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-6 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={onBack}>
          Back
        </Button>
        <Button variant="primary" disabled={pending} onClick={() => void save()}>
          {pending ? 'Saving...' : 'Continue'}
        </Button>
      </div>
    </>
  );
}
