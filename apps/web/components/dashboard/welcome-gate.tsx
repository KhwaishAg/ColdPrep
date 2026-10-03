'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ProfileSummary } from '@coldprep/shared';
import { useApiResource } from '@/lib/use-api-resource';
import { Button } from '@/components/ui/button';
import type { ProfileData } from '@/components/profile/types';

/**
 * Sends a student who has not finished onboarding to it (UI §44), and shows the
 * first-dashboard summary right after they finish (UI §45).
 *
 * It is a gate on the dashboard only, not the whole app: someone who wants to
 * look around first is not locked out of the rest.
 */
export function WelcomeGate(): React.ReactElement | null {
  const router = useRouter();
  const welcome = useSearchParams().get('welcome') === '1';
  const profile = useApiResource<ProfileData>('/me/profile');
  const summary = useApiResource<ProfileSummary>(welcome ? '/me/profile/summary' : null);

  const needsOnboarding =
    profile.status === 'success' && profile.data && !profile.data.onboardingCompletedAt;

  React.useEffect(() => {
    if (needsOnboarding) router.replace('/onboarding');
  }, [needsOnboarding, router]);

  if (!welcome || !summary.data) return null;
  const s = summary.data;

  const counts: [number, string, string][] = [
    [s.skillCount, 'skill', 'skills'],
    [s.projectCount, 'project', 'projects'],
    [s.experienceCount, 'experience', 'experiences'],
    [s.targetRoleCount, 'target role', 'target roles'],
  ];

  return (
    <section
      aria-labelledby="ready"
      className="mb-4 rounded-card border border-border bg-surface p-5"
    >
      <h2 id="ready" className="text-[15px]">
        Your ColdPrep is ready.
      </h2>
      <p className="mt-3 text-xs text-text-muted">We have</p>
      <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
        {counts.map(([n, one, many]) => (
          <li key={many} className="text-[13px] text-text-secondary">
            <span className="tabular mr-1 text-lg font-bold text-text">{n}</span>
            {n === 1 ? one : many}
          </li>
        ))}
      </ul>

      <p className="mt-4 text-xs text-text-muted">Your first priority</p>
      <p className="mt-0.5 text-[13px] font-medium text-text">
        {s.unsupportedSkillCount > 0
          ? `Link your skills to projects — ${s.unsupportedSkillCount} have nothing backing them up yet.`
          : 'Complete your placement profile.'}
      </p>
      <Button asChild variant="primary" size="sm" className="mt-3">
        <Link href="/profile">Review profile</Link>
      </Button>
    </section>
  );
}
