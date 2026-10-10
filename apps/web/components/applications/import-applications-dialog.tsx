'use client';

import * as React from 'react';
import { Check, CircleAlert, Download, Minus } from 'lucide-react';
import { IMPORT_TEMPLATE, MAX_IMPORT_CHARS, STAGE_LABELS, type ImportRow } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { FormDialog } from '@/components/shared/form-dialog';
import { toast } from '@/components/shared/toaster';

type Status = 'NEW' | 'EXISTS' | 'INVALID';
interface Preview {
  delimiter: string;
  ignoredColumns: string[];
  problems: string[];
  rows: (ImportRow & { status: Status })[];
  counts: { new: number; exists: number; invalid: number };
}
interface Result {
  created: number;
  existed: number;
  skipped: number;
  failed: number;
}

const STATUS_WORDS: Record<Status, string> = {
  NEW: 'Will be added',
  EXISTS: 'Already in ColdPrep',
  INVALID: 'Cannot be read',
};

/**
 * Bring a spreadsheet in (CSV). Three steps and a way out at each: choose the file, see what
 * will happen to every row, then import. Nothing is created until the last button, the file is
 * read again on the server, and importing the same file twice adds nothing the second time.
 */
export function ImportApplicationsDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}): React.ReactElement {
  const [csv, setCsv] = React.useState<string | null>(null);
  const [fileName, setFileName] = React.useState('');
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [result, setResult] = React.useState<Result | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function reset(): void {
    setCsv(null);
    setFileName('');
    setPreview(null);
    setResult(null);
    setError(null);
    setPending(false);
  }

  function close(next: boolean): void {
    if (!next) reset();
    onOpenChange(next);
  }

  async function choose(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setPreview(null);
    if (file.size > MAX_IMPORT_CHARS * 2) {
      setError('That file is too large. Split it into smaller sheets and import them one by one.');
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    setCsv(text);
    setPending(true);
    try {
      setPreview(await apiSend<Preview>('POST', '/applications/import/preview', { csv: text }));
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'That file could not be read.');
    } finally {
      setPending(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (result) {
      close(false);
      return;
    }
    if (!csv || !preview || preview.counts.new === 0) return;
    setPending(true);
    setError(null);
    try {
      const done = await apiSend<Result>('POST', '/applications/import', { csv });
      setResult(done);
      onImported();
      toast.success(
        done.created === 1 ? 'Added 1 application.' : `Added ${done.created} applications.`,
      );
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'The import did not finish. Try again.');
    } finally {
      setPending(false);
    }
  }

  function downloadTemplate(): void {
    const url = URL.createObjectURL(new Blob([IMPORT_TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'coldprep-applications-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const importable = preview?.counts.new ?? 0;

  return (
    <FormDialog
      open={open}
      onOpenChange={close}
      title="Import from a spreadsheet"
      description="Bring in what you already track. Nothing is changed until you confirm, and importing the same file again adds nothing."
      onSubmit={(e) => void submit(e)}
      submitLabel={
        result
          ? 'Done'
          : importable > 0
            ? `Import ${importable} ${importable === 1 ? 'application' : 'applications'}`
            : 'Import'
      }
      pending={pending}
      error={error}
      wide
    >
      {result ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          <p className="flex items-center gap-2 text-sm font-medium text-text">
            <Check className="size-4 text-tone-success" aria-hidden />
            {result.created} added
          </p>
          <ul className="text-xs text-text-secondary">
            {result.existed > 0 ? <li>{result.existed} were already in ColdPrep.</li> : null}
            {result.skipped > 0 ? (
              <li>{result.skipped} could not be read and were skipped.</li>
            ) : null}
            {result.failed > 0 ? <li>{result.failed} did not save. Try them again.</li> : null}
          </ul>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <label htmlFor="import-file" className="text-xs font-medium text-text">
              A CSV file
            </label>
            <input
              id="import-file"
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              onChange={(e) => void choose(e)}
              className="block w-full text-sm text-text-secondary file:mr-3 file:rounded-control file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium file:text-text"
            />
            <p className="text-xs text-text-muted">
              Columns are matched by name: Company and Role are needed; Stage, Type, Channel,
              Location, Link, Applied on and Notes are used if present. In Excel or Sheets, use File
              → Download → CSV.{' '}
              <button
                type="button"
                onClick={downloadTemplate}
                className="inline-flex items-center gap-1 text-link underline underline-offset-2"
              >
                <Download className="size-3" aria-hidden />
                Download a template
              </button>
            </p>
          </div>

          {preview ? (
            <div className="flex flex-col gap-2">
              {preview.problems.map((p) => (
                <p
                  key={p}
                  role="alert"
                  className="flex items-start gap-1.5 text-xs text-tone-warning"
                >
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {p}
                </p>
              ))}
              {preview.rows.length > 0 ? (
                <>
                  <p className="text-xs text-text-secondary" aria-live="polite">
                    {fileName}: {preview.counts.new} to add, {preview.counts.exists} already here,{' '}
                    {preview.counts.invalid} that cannot be read.
                  </p>
                  <div className="max-h-72 overflow-auto rounded-control border border-border">
                    <table className="w-full text-left text-xs">
                      <caption className="sr-only">What will happen to each row</caption>
                      <thead className="bg-surface-2 text-text-secondary">
                        <tr>
                          <th scope="col" className="px-2.5 py-1.5 font-medium">
                            Line
                          </th>
                          <th scope="col" className="px-2.5 py-1.5 font-medium">
                            Company
                          </th>
                          <th scope="col" className="px-2.5 py-1.5 font-medium">
                            Role
                          </th>
                          <th scope="col" className="px-2.5 py-1.5 font-medium">
                            Stage
                          </th>
                          <th scope="col" className="px-2.5 py-1.5 font-medium">
                            What happens
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.map((r) => (
                          <tr key={r.line} className="border-t border-border-subtle align-top">
                            <td className="tabular px-2.5 py-1.5 text-text-muted">{r.line}</td>
                            <td className="px-2.5 py-1.5 text-text">{r.company || '—'}</td>
                            <td className="px-2.5 py-1.5 text-text">{r.role || '—'}</td>
                            <td className="px-2.5 py-1.5 text-text-secondary">
                              {r.status === 'INVALID' ? '—' : STAGE_LABELS[r.stage].label}
                            </td>
                            <td className="px-2.5 py-1.5">
                              <span
                                className={
                                  r.status === 'NEW'
                                    ? 'inline-flex items-center gap-1 text-tone-success'
                                    : r.status === 'EXISTS'
                                      ? 'inline-flex items-center gap-1 text-text-secondary'
                                      : 'inline-flex items-center gap-1 text-tone-danger'
                                }
                              >
                                {r.status === 'NEW' ? (
                                  <Check className="size-3.5" aria-hidden />
                                ) : r.status === 'EXISTS' ? (
                                  <Minus className="size-3.5" aria-hidden />
                                ) : (
                                  <CircleAlert className="size-3.5" aria-hidden />
                                )}
                                {STATUS_WORDS[r.status]}
                              </span>
                              {[...r.problems, ...r.notices].map((m) => (
                                <span key={m} className="mt-0.5 block text-text-muted">
                                  {m}
                                </span>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
              {preview.ignoredColumns.length > 0 ? (
                <p className="text-xs text-text-muted">
                  Not used: {preview.ignoredColumns.join(', ')}.
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </FormDialog>
  );
}
