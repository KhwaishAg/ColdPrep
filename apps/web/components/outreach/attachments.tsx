'use client';

import * as React from 'react';
import Link from 'next/link';
import { CircleAlert, FileText, Loader2, Paperclip, X } from 'lucide-react';
import {
  ATTACH_MAX_FILES,
  ATTACH_MAX_TOTAL_BYTES,
  ATTACHMENT_TYPES_SENTENCE,
  formatBytes,
} from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import type { OutreachDetail } from './types';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

const selectClass =
  'h-9 rounded-control border border-border bg-surface px-2 text-xs text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/**
 * What goes with the email (FR-024): the resume in one click, or any file from the
 * student's computer. Before the send the confirmation names every file, and a file added
 * or removed afterwards needs a new confirmation, so what is listed here is what is sent.
 */
export function Attachments({
  detail: d,
  editable,
  reload,
}: {
  detail: OutreachDetail;
  editable: boolean;
  reload: () => void;
}): React.ReactElement | null {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resumeId, setResumeId] = React.useState('');

  // Nothing was attached and it has gone: nothing to show.
  if (!editable && d.attachments.length === 0) return null;

  const full = d.attachments.length >= ATTACH_MAX_FILES;
  const chosenResume = d.resumes.find((r) => r.id === resumeId) ?? d.resumes[0];

  async function attachResume(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await apiSend('POST', `/outreach/${d.id}/attachments/resume`, {
        ...(chosenResume ? { resumeId: chosenResume.id } : {}),
      });
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That did not attach. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function attachFile(file: File): Promise<void> {
    setError(null);
    if (file.size > ATTACH_MAX_TOTAL_BYTES) {
      setError(
        `That file is ${formatBytes(file.size)}. Attachments can be ${formatBytes(ATTACH_MAX_TOTAL_BYTES)} in total.`,
      );
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      // Not apiFetch: the browser must set the multipart boundary itself.
      const res = await fetch(`${API}/outreach/${d.id}/attachments`, {
        method: 'POST',
        body,
        credentials: 'include',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(data?.message ?? 'That file did not attach. Try again.');
      }
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file did not attach. Try again.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove(id: string): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await apiSend('DELETE', `/outreach/${d.id}/attachments/${id}`);
      reload();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not remove that. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Attachments"
      iconName="Paperclip"
      meta={d.attachments.length > 0 ? String(d.attachments.length) : undefined}
    >
      {d.attachments.length === 0 ? (
        <p className="px-4 py-3 text-xs text-text-secondary">
          Nothing is attached. Add your resume, or a file from your computer.
        </p>
      ) : (
        d.attachments.map((a) => (
          <SectionRow key={a.id}>
            <FileText className="size-4 shrink-0 text-text-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] text-text">{a.fileName}</p>
              <p className="text-xs text-text-muted">
                {formatBytes(a.sizeBytes)}
                {a.kind === 'RESUME' ? ' · your resume' : ''}
              </p>
            </div>
            {editable ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${a.fileName}`}
                disabled={busy}
                onClick={() => void remove(a.id)}
              >
                <X className="size-4" aria-hidden />
              </Button>
            ) : null}
          </SectionRow>
        ))
      )}

      {editable ? (
        <div className="flex flex-col gap-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {d.resumes.length > 0 ? (
              <>
                {d.resumes.length > 1 ? (
                  <select
                    aria-label="Which resume"
                    className={selectClass}
                    value={chosenResume?.id ?? ''}
                    onChange={(e) => setResumeId(e.target.value)}
                    disabled={busy || full}
                  >
                    {d.resumes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                        {r.isPrimary ? ' (main)' : ''}
                      </option>
                    ))}
                  </select>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || full}
                  onClick={() => void attachResume()}
                >
                  Attach resume
                </Button>
              </>
            ) : (
              <p className="text-xs text-text-secondary">
                No resume uploaded yet.{' '}
                <Link href="/profile" className="text-link underline underline-offset-2">
                  Add one in your profile
                </Link>
                .
              </p>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || full}
              onClick={() => input.current?.click()}
            >
              <Paperclip className="size-4" aria-hidden />
              Attach a file
            </Button>
            <input
              ref={input}
              type="file"
              className="sr-only"
              aria-label="Choose a file to attach"
              tabIndex={-1}
              accept=".pdf,.docx,.png,.jpg,.jpeg"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void attachFile(file);
              }}
            />
            {busy ? (
              <Loader2
                className="size-4 animate-spin text-text-muted motion-reduce:animate-none"
                aria-label="Working"
              />
            ) : null}
          </div>
          <p className="text-xs text-text-muted">
            Up to {ATTACH_MAX_FILES} files, {formatBytes(ATTACH_MAX_TOTAL_BYTES)} in total.{' '}
            {ATTACHMENT_TYPES_SENTENCE}. You will see every file again before it is sent.
          </p>
          {error ? (
            <p role="alert" className="flex items-start gap-1.5 text-xs text-tone-danger">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}
