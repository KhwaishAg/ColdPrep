'use client';

import * as React from 'react';
import { Download } from 'lucide-react';
import { humanise, type ExportSummary } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Section, SectionRow } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { toast } from '@/components/shared/toaster';

const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

const kb = (bytes: number): string =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * UI §30 → Data Export (SRS 8.2, NFR-008): everything ColdPrep holds about you, as one file you
 * can open. It is made in the background and kept for a day, and says what is in it. Passwords,
 * sign-in sessions and the tokens that connect your email are never in it.
 */
export function DataExportSection(): React.ReactElement {
  const exports = useApiResource<ExportSummary[]>('/me/privacy/exports');
  const [pending, setPending] = React.useState(false);

  // While one is being made, look again every few seconds. It stops when it is ready.
  const working = exports.data?.some((e) => e.status === 'QUEUED' || e.status === 'RUNNING');
  const reload = exports.reload;
  React.useEffect(() => {
    if (!working) return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [working, reload]);

  async function request(): Promise<void> {
    setPending(true);
    try {
      await apiSend('POST', '/me/privacy/exports');
      reload();
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not start that. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Section
      title="Data Export"
      iconName="FileText"
      description="Download everything ColdPrep holds about you, in a readable file."
      action={
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || Boolean(working)}
          onClick={() => void request()}
        >
          {working ? 'Preparing…' : 'Prepare my data'}
        </Button>
      }
    >
      <SectionRow className="items-start">
        <p className="text-xs leading-relaxed text-text-secondary">
          Your profile, companies, applications, emails, tasks, preparation and Placement Memory, as
          a JSON file. It does not include your password, your sign-in sessions or the tokens that
          connect your Gmail and calendar. The link works for 24 hours, and only while you are
          signed in.
        </p>
      </SectionRow>

      <DataState
        status={exports.status}
        data={exports.data}
        loading={<SkeletonRows rows={1} withAvatar={false} />}
        empty={{
          iconName: 'FileText',
          title: 'No export yet.',
          description: 'Choose “Prepare my data” and it will appear here when it is ready.',
        }}
        error={{ message: exports.error?.message, onRetry: exports.reload }}
      >
        {(rows) =>
          rows.map((row) => (
            <SectionRow key={row.id} className="items-start py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-text">
                  {formatDateTime(new Date(row.createdAt))}
                </p>
                <p className="text-xs text-text-secondary">
                  {row.status === 'SUCCEEDED'
                    ? row.downloadable
                      ? `Ready${row.sizeBytes ? ` · ${kb(row.sizeBytes)}` : ''} · until ${formatDateTime(new Date(row.expiresAt as string))}`
                      : 'Expired. Prepare it again if you need it.'
                    : row.status === 'FAILED'
                      ? 'That did not work. Try again.'
                      : 'Being prepared…'}
                </p>
                {row.counts && row.downloadable ? (
                  <p className="mt-1 text-xs leading-relaxed text-text-muted">
                    {Object.entries(row.counts)
                      .slice(0, 8)
                      .map(([name, n]) => `${n} ${humanise(name).toLowerCase()}`)
                      .join(' · ')}
                    {Object.keys(row.counts).length > 8 ? ' · and more' : ''}
                  </p>
                ) : null}
              </div>
              {row.downloadable ? (
                <Button asChild size="sm" variant="primary">
                  <a href={`${API_ORIGIN}/me/privacy/exports/${row.id}/download`}>
                    <Download className="size-3.5" aria-hidden />
                    Download
                  </a>
                </Button>
              ) : null}
            </SectionRow>
          ))
        }
      </DataState>
    </Section>
  );
}
