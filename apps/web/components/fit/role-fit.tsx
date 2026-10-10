'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, CircleAlert, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import {
  type FitBand,
  type FitEvidence,
  type FitGap,
  type FitNote,
  type JobResult,
  taskFromGap,
} from '@coldprep/shared';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useApiResource } from '@/lib/use-api-resource';
import { Button } from '@/components/ui/button';
import { AiMark, AiSurface } from '@/components/ai/ai-mark';
import { SkeletonRows } from '@/components/shared/skeleton';
import { toast } from '@/components/shared/toaster';
import { FitBadge } from './fit-badge';

export interface FitData {
  latest: {
    id: string;
    score: number | null;
    band: FitBand | null;
    scoredCount: number;
    evidence: FitEvidence[];
    gaps: FitGap[];
    notes: FitNote[];
    summary: string | null;
    summaryIsAi: boolean;
    modelVersion: string | null;
    isDemo: boolean;
    createdAt: string;
  } | null;
  history: { id: string; score: number | null; band: FitBand | null; createdAt: string }[];
  stale: boolean;
  profileReady: boolean;
  requirementCount: number;
}

const STRENGTH: Record<FitEvidence['strength'], string> = {
  STRONG: 'Strong',
  GOOD: 'Good',
  PARTIAL: 'Partial',
};

const SEVERITY: Record<FitGap['severity'], string> = {
  HIGH: 'Must-have',
  MEDIUM: 'Worth strengthening',
  LOW: 'A plus',
};

/**
 * Why you fit, Potential gaps and Your match (UI 19, FR-023).
 *
 * A number is never shown on its own: it sits beside the band, and under it are
 * the evidence it rests on and the gaps it leaves. Each strength names the skill,
 * project or experience behind it. Where a model helped, it says so; the score is
 * always the rules' (SRS 11). Checking is a queued job with real progress.
 */
export function RoleFit({
  opportunityId,
  requirementCount,
  companyId,
  roleTitle,
}: {
  opportunityId: string;
  requirementCount: number;
  /** With these, a gap can become a task linked to the company (close-the-gap). */
  companyId?: string;
  roleTitle?: string;
}): React.ReactElement {
  const fit = useApiResource<FitData>(`/opportunities/${opportunityId}/fit`);
  const [running, setRunning] = React.useState(false);
  const [progress, setProgress] = React.useState('Comparing against your profile...');
  const [error, setError] = React.useState<string | null>(null);

  async function check(): Promise<void> {
    setError(null);
    setRunning(true);
    setProgress('Comparing against your profile...');
    try {
      const job = await apiSend<JobResult>(
        'POST',
        `/opportunities/${opportunityId}/fit-assessment`,
        {
          useAi: true,
        },
      );
      for (let i = 0; i < 120; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const status = await apiFetch<JobResult>(`/jobs/${job.jobId}`);
        if (status.status === 'FAILED')
          throw new Error(status.failureReason ?? 'That did not finish.');
        if (status.status === 'SUCCEEDED') {
          fit.reload();
          return;
        }
        if (status.progressMessage) setProgress(status.progressMessage);
      }
      throw new Error('That is taking longer than expected. Try again in a moment.');
    } catch (e) {
      const message =
        e instanceof ApiRequestError || e instanceof Error ? e.message : 'That did not finish.';
      setError(message);
      toast.error(message);
    } finally {
      setRunning(false);
    }
  }

  const data = fit.data;
  const latest = data?.latest ?? null;

  return (
    <section
      aria-label="Your fit with this role"
      className="mt-3 flex flex-col gap-3 border-t border-border-subtle pt-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-semibold text-text">Your match</h3>
        {latest ? <FitBadge score={latest.score} band={latest.band} /> : null}
        {latest && latest.score === null ? (
          <span className="text-xs text-text-muted">Not enough to judge</span>
        ) : null}
        {latest?.isDemo ? <span className="text-[11px] text-text-muted">Demo data</span> : null}
        <div className="ml-auto">
          {data && data.profileReady && requirementCount > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => void check()} disabled={running}>
              {running ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden />
              )}
              {latest ? 'Check again' : 'Check how you fit'}
            </Button>
          ) : null}
        </div>
      </div>

      {running ? (
        <p role="status" aria-live="polite" className="text-xs text-text-secondary">
          {progress}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-tone-danger">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {fit.status === 'loading' ? <SkeletonRows rows={2} /> : null}
      {fit.status === 'error' ? (
        <p className="text-xs text-text-secondary">
          Could not load the fit.{' '}
          <button
            type="button"
            onClick={fit.reload}
            className="text-link underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      ) : null}

      {data && !data.profileReady ? (
        <p className="text-xs leading-relaxed text-text-secondary">
          There is nothing in your profile to compare yet.{' '}
          <Link href="/profile" className="text-link underline underline-offset-2">
            Add skills, projects or experience
          </Link>{' '}
          and ColdPrep shows what you have for this role and where the gaps are.
        </p>
      ) : null}

      {data && data.profileReady && requirementCount === 0 ? (
        <p className="text-xs leading-relaxed text-text-secondary">
          This role has no requirements recorded, so there is nothing to compare. Read its posting
          to add them.
        </p>
      ) : null}

      {data && data.profileReady && requirementCount > 0 && !latest && !running ? (
        <p className="text-xs leading-relaxed text-text-secondary">
          Not checked yet. ColdPrep compares what this role asks for with your skills, projects and
          experience, and shows what it found.
        </p>
      ) : null}

      {latest ? (
        <>
          {data?.stale ? (
            <p className="rounded-control border border-tone-warning/30 bg-tone-warning-surface px-3 py-2 text-xs text-text">
              Your profile or this role has changed since this was worked out. Check again to bring
              it up to date.
            </p>
          ) : null}

          {latest.summary ? (
            latest.summaryIsAi ? (
              <AiSurface
                label="AI summary"
                meta={`Checked ${formatDateTime(new Date(latest.createdAt))}`}
              >
                <p className="text-[13px] leading-relaxed text-text">{latest.summary}</p>
              </AiSurface>
            ) : (
              <p className="text-[13px] leading-relaxed text-text">{latest.summary}</p>
            )
          ) : null}

          <EvidenceList evidence={latest.evidence} />
          <GapList gaps={latest.gaps} companyId={companyId} roleTitle={roleTitle} />

          {latest.notes.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {latest.notes.map((n, i) => (
                <li key={i} className="text-xs text-text-secondary">
                  {n.kind === 'CHECK' ? (
                    <span className="font-medium text-text">Check: </span>
                  ) : null}
                  {n.text}
                </li>
              ))}
            </ul>
          ) : null}

          <details className="text-xs text-text-secondary">
            <summary className="cursor-pointer text-text-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-ring">
              How this is worked out
            </summary>
            <div className="mt-1.5 flex flex-col gap-1.5 leading-relaxed">
              <p>
                Each requirement is compared with your skills, projects and experience. Must-haves
                count three times as much as nice-to-haves. A skill you list with a project behind
                it counts for more than a bare claim. The match is the share of that weight your
                profile covers
                {latest.score !== null ? `, from ${latest.scoredCount} requirements` : ''}.
              </p>
              <p>
                The number comes from these rules, not from a model. Where AI is marked, it only
                pointed at something already in your profile or wrote the summary above.
                Responsibilities, location and pay are not part of the number.
              </p>
              {data && data.history.length > 1 ? (
                <p>
                  Earlier checks:{' '}
                  {data.history
                    .slice(1, 5)
                    .map(
                      (h) =>
                        `${h.score === null ? 'not enough to judge' : `${h.score}%`} on ${formatDateTime(new Date(h.createdAt))}`,
                    )
                    .join('; ')}
                  .
                </p>
              ) : null}
            </div>
          </details>
        </>
      ) : null}
    </section>
  );
}

function EvidenceList({ evidence }: { evidence: FitEvidence[] }): React.ReactElement | null {
  if (evidence.length === 0) return null;
  return (
    <div>
      <h4 className="mb-1.5 text-xs font-semibold text-text">
        Why you fit <span className="font-normal text-text-muted">{evidence.length}</span>
      </h4>
      <ul className="flex flex-col gap-1.5">
        {evidence.map((e) => (
          <li key={e.requirementId} className="flex items-start gap-2">
            <Check className="mt-0.5 size-3.5 shrink-0 text-tone-success" aria-hidden />
            <div className="min-w-0">
              <p className="text-[13px] text-text">
                <span className="font-medium">{e.requirement}</span>{' '}
                <span className="text-xs text-text-muted">
                  {STRENGTH[e.strength]}
                  {e.isMandatory ? ' · must-have' : ''}
                </span>
                {e.viaAi ? <AiMark label="AI found" size="xs" className="ml-1.5" /> : null}
              </p>
              <p className="text-xs leading-relaxed text-text-secondary">
                {e.how}{' '}
                {e.evidenceType !== 'EDUCATION' ? (
                  <Link href="/profile" className="text-link underline underline-offset-2">
                    See in your profile
                  </Link>
                ) : null}
              </p>
              {e.quote ? (
                <p className="text-[11px] text-text-muted">From your profile: “{e.quote}”</p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GapList({
  gaps,
  companyId,
  roleTitle,
}: {
  gaps: FitGap[];
  companyId?: string;
  roleTitle?: string;
}): React.ReactElement | null {
  const [added, setAdded] = React.useState<Record<string, 'saving' | 'done'>>({});
  if (gaps.length === 0) return null;

  async function addTask(gap: FitGap): Promise<void> {
    setAdded((a) => ({ ...a, [gap.requirementId]: 'saving' }));
    try {
      await apiSend('POST', '/tasks', taskFromGap(gap, { companyId, roleTitle }));
      setAdded((a) => ({ ...a, [gap.requirementId]: 'done' }));
      toast.success('Added to your tasks.');
    } catch (e) {
      setAdded((a) => {
        const { [gap.requirementId]: _removed, ...rest } = a;
        return rest;
      });
      toast.error(e instanceof Error ? e.message : 'That did not save. Try again.');
    }
  }

  return (
    <div>
      <h4 className="mb-1.5 text-xs font-semibold text-text">
        Potential gaps <span className="font-normal text-text-muted">{gaps.length}</span>
      </h4>
      <ul className="flex flex-col gap-1.5">
        {gaps.map((g, i) => (
          <li key={`${g.requirementId}-${i}`} className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-tone-warning" aria-hidden />
            <div className="min-w-0">
              <p className="text-[13px] text-text">
                <span className="font-medium">{g.requirement}</span>{' '}
                <span className="text-xs text-text-muted">{SEVERITY[g.severity]}</span>
              </p>
              <p className="text-xs leading-relaxed text-text-secondary">{g.reason}</p>
              <p className="text-xs leading-relaxed text-text-muted">{g.suggestion}</p>
              {added[g.requirementId] === 'done' ? (
                <span className="mt-1 inline-flex items-center gap-1 text-xs text-tone-success">
                  <Check className="size-3.5" aria-hidden /> Added to your tasks
                </span>
              ) : (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="mt-1 h-auto p-0 text-xs"
                  disabled={added[g.requirementId] === 'saving'}
                  onClick={() => void addTask(g)}
                >
                  {added[g.requirementId] === 'saving' ? 'Adding...' : 'Add as a task'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
