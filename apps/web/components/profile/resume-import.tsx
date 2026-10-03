'use client';

import * as React from 'react';
import { FileText, Upload } from 'lucide-react';
import {
  PROFICIENCY_LABELS,
  PROFICIENCY_LEVELS,
  RESUME_MAX_BYTES,
  type JobResult,
  type ProficiencyLevel,
  type ResumeExtraction,
} from '@coldprep/shared';
import { apiFetch, apiSend, ApiRequestError } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { AiSurface } from '@/components/ai/ai-mark';
import { toast } from '@/components/shared/toaster';

interface ResumeSummary {
  id: string;
  fileName: string;
  sizeBytes: number;
  extractedAt: string | null;
  confirmedAt: string | null;
}
interface ResumeDetail extends ResumeSummary {
  extraction: ResumeExtraction | null;
}
interface AiStatus {
  configured: boolean;
  enabled: boolean;
}

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Resume import (FR-005, UI §44 step 3).
 *
 * Upload → queued read with real progress text → review → confirm. The student
 * is shown everything the model found, can untick or correct it, and *only
 * what they confirm is saved*. Nothing is written to the profile on the way.
 */
export function ResumeImport({
  onImported,
  heading = true,
}: {
  onImported: () => void;
  heading?: boolean;
}): React.ReactElement {
  const resumes = useApiResource<ResumeSummary[]>('/me/resumes');
  const ai = useApiResource<AiStatus>('/me/ai-status');
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [progress, setProgress] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [review, setReview] = React.useState<ResumeDetail | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const latest = resumes.data?.[0] ?? null;
  const current = activeId ?? latest?.id ?? null;

  async function upload(file: File): Promise<void> {
    setError(null);
    if (file.size > RESUME_MAX_BYTES) {
      setError(`That file is over ${RESUME_MAX_BYTES / 1024 / 1024} MB. Try a smaller export.`);
      return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      // Not apiFetch: the browser must set the multipart boundary itself.
      const res = await fetch(`${API}/me/resumes`, {
        method: 'POST',
        body,
        credentials: 'include',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(data?.message ?? 'That upload did not work. Try again.');
      }
      const created = (await res.json()) as { id: string };
      setActiveId(created.id);
      resumes.reload();
      toast.success('Resume uploaded');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That upload did not work. Try again.');
    } finally {
      setUploading(false);
    }
  }

  async function read(id: string): Promise<void> {
    setError(null);
    setProgress('Reading your resume...');
    try {
      const job = await apiSend<JobResult>('POST', `/me/resumes/${id}/extract`);
      // Polls the job status endpoint (SRS §6.6) and shows its real message.
      for (let i = 0; i < 120; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        const status = await apiFetch<JobResult>(`/jobs/${job.jobId}`);
        if (status.progressMessage) setProgress(status.progressMessage);
        if (status.status === 'SUCCEEDED') {
          setReview(await apiFetch<ResumeDetail>(`/me/resumes/${id}`));
          setProgress(null);
          return;
        }
        if (status.status === 'FAILED')
          throw new Error(status.failureReason ?? 'That did not finish.');
      }
      throw new Error('That is taking longer than expected. Try again in a moment.');
    } catch (e) {
      setProgress(null);
      setError(
        e instanceof ApiRequestError || e instanceof Error
          ? e.message
          : 'That did not finish. Try again.',
      );
    }
  }

  const aiBlocked = ai.data && (!ai.data.configured || !ai.data.enabled);

  const body = (
    <>
      <SectionRow className="flex-col items-stretch gap-3">
        {error ? (
          <p
            role="alert"
            className="rounded-control border border-tone-danger/25 bg-tone-danger-surface px-3 py-2 text-xs text-tone-danger"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            aria-label="Choose a resume file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = '';
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="size-3.5" aria-hidden />
            {uploading ? 'Uploading...' : latest ? 'Upload a different resume' : 'Upload resume'}
          </Button>
          <span className="text-xs text-text-muted">
            PDF or Word, up to {RESUME_MAX_BYTES / 1024 / 1024} MB.
          </span>
        </div>

        {latest ? (
          <div className="flex items-center gap-2 text-[13px] text-text">
            <FileText className="size-4 text-text-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{latest.fileName}</span>
            {latest.confirmedAt ? (
              <span className="text-xs text-tone-success">Imported</span>
            ) : null}
            {!aiBlocked ? (
              <Button
                size="sm"
                variant="primary"
                disabled={Boolean(progress)}
                onClick={() => current && void read(current)}
              >
                {progress ?? 'Read my resume'}
              </Button>
            ) : null}
          </div>
        ) : null}

        {aiBlocked ? (
          <p className="text-xs leading-relaxed text-text-secondary">
            {!ai.data?.configured
              ? 'Reading a resume needs an AI model key, which has not been set up on this installation. Your file is stored, and you can add your skills, projects and experience by hand below.'
              : 'AI features are turned off in Settings → AI Preferences. Turn them on to read your resume, or add everything by hand below.'}
          </p>
        ) : null}
      </SectionRow>

      {review?.extraction ? (
        <ReviewPanel
          resumeId={review.id}
          extraction={review.extraction}
          onDone={() => {
            setReview(null);
            resumes.reload();
            onImported();
          }}
          onCancel={() => setReview(null)}
        />
      ) : null}
    </>
  );

  return heading ? (
    <Section
      title="Resume"
      iconName="FileText"
      description="Upload your resume and review what is found before anything is saved."
    >
      {body}
    </Section>
  ) : (
    <div className="rounded-card border border-border bg-surface">{body}</div>
  );
}

function ReviewPanel({
  resumeId,
  extraction,
  onDone,
  onCancel,
}: {
  resumeId: string;
  extraction: ResumeExtraction;
  onDone: () => void;
  onCancel: () => void;
}): React.ReactElement {
  const [skills, setSkills] = React.useState(
    extraction.skills.map((s) => ({
      ...s,
      keep: true,
      proficiency: s.suggestedProficiency as ProficiencyLevel,
    })),
  );
  const [projects, setProjects] = React.useState(
    extraction.projects.map((p) => ({ ...p, keep: true })),
  );
  const [experiences, setExperiences] = React.useState(
    extraction.experiences.map((e) => ({ ...e, keep: true })),
  );
  const [education, setEducation] = React.useState(
    extraction.education.map((e) => ({ ...e, keep: true })),
  );
  const [saving, setSaving] = React.useState(false);

  const total =
    skills.filter((s) => s.keep).length +
    projects.filter((p) => p.keep).length +
    experiences.filter((e) => e.keep).length +
    education.filter((e) => e.keep).length;

  async function confirm(): Promise<void> {
    setSaving(true);
    try {
      await apiSend('POST', `/me/resumes/${resumeId}/confirm`, {
        skills: skills
          .filter((s) => s.keep)
          .map((s) => ({ name: s.name, proficiency: s.proficiency })),
        projects: projects
          .filter((p) => p.keep)
          .map(({ name, description, stack, metrics }) => ({ name, description, stack, metrics })),
        experiences: experiences
          .filter((e) => e.keep)
          .map(({ organization, role, location, description, isCurrent }) => ({
            organization,
            role,
            location,
            description,
            isCurrent,
          })),
        education: education
          .filter((e) => e.keep)
          .map(({ institution, degree, branch, score }) => ({
            institution,
            degree,
            branch,
            score,
          })),
      });
      toast.success(`Added ${total} things to your profile`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save that. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const empty =
    total === 0 && skills.length + projects.length + experiences.length + education.length === 0;

  return (
    <div className="border-t border-border p-4">
      <AiSurface label="AI suggestion" meta="Nothing is saved until you confirm">
        {empty ? (
          <p className="text-[13px] text-text">
            Nothing could be pulled out of that file with confidence. Add your details by hand
            below.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-xs leading-relaxed text-text-secondary">
              Untick anything that is wrong. Every item points back to the text it was read from.
            </p>

            {skills.length > 0 ? (
              <ReviewGroup title="Skills" count={skills.filter((s) => s.keep).length}>
                {skills.map((s, i) => (
                  <ReviewItem
                    key={s.name}
                    keep={s.keep}
                    onKeep={(keep) =>
                      setSkills((l) => l.map((x, j) => (j === i ? { ...x, keep } : x)))
                    }
                    title={s.name}
                    quote={s.sourceQuote}
                    trailing={
                      <select
                        aria-label={`Proficiency for ${s.name}`}
                        value={s.proficiency}
                        onChange={(e) =>
                          setSkills((l) =>
                            l.map((x, j) =>
                              j === i
                                ? { ...x, proficiency: e.target.value as ProficiencyLevel }
                                : x,
                            ),
                          )
                        }
                        className="h-7 rounded-control border border-border bg-surface px-1.5 text-xs text-text"
                      >
                        {PROFICIENCY_LEVELS.map((p) => (
                          <option key={p} value={p}>
                            {PROFICIENCY_LABELS[p].label}
                          </option>
                        ))}
                      </select>
                    }
                  />
                ))}
              </ReviewGroup>
            ) : null}

            {projects.length > 0 ? (
              <ReviewGroup title="Projects" count={projects.filter((p) => p.keep).length}>
                {projects.map((p, i) => (
                  <ReviewItem
                    key={p.name}
                    keep={p.keep}
                    onKeep={(keep) =>
                      setProjects((l) => l.map((x, j) => (j === i ? { ...x, keep } : x)))
                    }
                    title={p.name}
                    subtitle={p.stack.join(', ')}
                    quote={p.sourceQuote}
                  />
                ))}
              </ReviewGroup>
            ) : null}

            {experiences.length > 0 ? (
              <ReviewGroup title="Experience" count={experiences.filter((e) => e.keep).length}>
                {experiences.map((e, i) => (
                  <ReviewItem
                    key={`${e.role}-${e.organization}`}
                    keep={e.keep}
                    onKeep={(keep) =>
                      setExperiences((l) => l.map((x, j) => (j === i ? { ...x, keep } : x)))
                    }
                    title={`${e.role} at ${e.organization}`}
                    quote={e.sourceQuote}
                  />
                ))}
              </ReviewGroup>
            ) : null}

            {education.length > 0 ? (
              <ReviewGroup title="Education" count={education.filter((e) => e.keep).length}>
                {education.map((e, i) => (
                  <ReviewItem
                    key={e.institution}
                    keep={e.keep}
                    onKeep={(keep) =>
                      setEducation((l) => l.map((x, j) => (j === i ? { ...x, keep } : x)))
                    }
                    title={e.institution}
                    subtitle={[e.degree, e.branch].filter(Boolean).join(' · ')}
                    quote={e.sourceQuote}
                  />
                ))}
              </ReviewGroup>
            ) : null}
          </div>
        )}
      </AiSurface>

      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          Discard
        </Button>
        {!empty ? (
          <Button
            variant="primary"
            size="sm"
            disabled={saving || total === 0}
            onClick={() => void confirm()}
          >
            {saving ? 'Saving...' : `Add ${total} to my profile`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ReviewGroup({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div>
      <p className="eyebrow mb-1.5">
        {title} · {count}
      </p>
      <ul className="flex flex-col gap-1">{children}</ul>
    </div>
  );
}

function ReviewItem({
  keep,
  onKeep,
  title,
  subtitle,
  quote,
  trailing,
}: {
  keep: boolean;
  onKeep: (keep: boolean) => void;
  title: string;
  subtitle?: string;
  quote: string;
  trailing?: React.ReactNode;
}): React.ReactElement {
  return (
    <li className="flex items-start gap-2.5 rounded-control bg-surface/60 px-2.5 py-2">
      <input
        type="checkbox"
        aria-label={`Keep ${title}`}
        checked={keep}
        onChange={(e) => onKeep(e.target.checked)}
        className="mt-0.5 size-4 accent-[var(--primary)]"
      />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-text">{title}</p>
        {subtitle ? <p className="text-xs text-text-secondary">{subtitle}</p> : null}
        <p className="mt-0.5 truncate text-[11px] text-text-muted" title={quote}>
          “{quote}”
        </p>
      </div>
      {trailing}
    </li>
  );
}
