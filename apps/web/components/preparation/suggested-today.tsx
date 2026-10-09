'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { TASK_PRIORITY_LABELS } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDuration } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { AiMark, AiSurface } from '@/components/ai/ai-mark';
import { StatusBadge } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import type { TaskSuggestionRow } from './types';

/**
 * Suggested for today (FR-064, FR-065): up to three things worth doing, each with the interview
 * or the recorded weakness it comes from. Nothing is added until the student takes it, and "Not
 * now" is remembered, so a suggestion is never a nag. Nothing is shown when there is nothing to
 * suggest, or if the suggestions cannot be loaded: they are never in the way of the day's tasks.
 */
export function SuggestedToday(): React.ReactElement | null {
  const suggestions = useApiResource<{ suggestions: TaskSuggestionRow[]; wordingPending: boolean }>(
    '/preparation/suggestions',
  );
  const [busy, setBusy] = React.useState<string | null>(null);

  // A model rewords the reasons in the background. Look again a few times for it, and then stop:
  // the rules' sentences are already there, so nothing waits on it.
  const pending = suggestions.data?.wordingPending ?? false;
  const looked = React.useRef(0);
  const reload = suggestions.reload;
  React.useEffect(() => {
    if (!pending) {
      looked.current = 0;
      return;
    }
    if (looked.current >= 3) return;
    const timer = setTimeout(() => {
      looked.current += 1;
      reload();
    }, 8000);
    return () => clearTimeout(timer);
  }, [pending, reload, suggestions.data]);

  const list = suggestions.data?.suggestions ?? [];
  if (suggestions.status !== 'success' || list.length === 0) return null;

  async function answer(s: TaskSuggestionRow, kind: 'accept' | 'dismiss'): Promise<void> {
    setBusy(s.key);
    try {
      await apiSend('POST', `/preparation/suggestions/${kind}`, { key: s.key });
      if (kind === 'accept') toast.success('Added to today');
      // Today, the board and this list all refresh.
      window.dispatchEvent(new Event('coldprep:changed'));
    } catch (e) {
      toast.error(e instanceof ApiRequestError ? e.message : 'Could not do that. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="Suggested for today">
      <AiSurface label="Suggested for today" meta="From your interviews and what you recorded">
        <ul className="flex flex-col divide-y divide-tone-ai/10">
          {list.map((s) => (
            <li
              key={s.key}
              className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-[13px] font-medium text-text">{s.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                  {s.reason}
                  {s.wording === 'AI' ? (
                    <AiMark label="Reworded by AI" size="xs" className="ml-2" />
                  ) : null}
                </p>
                <p className="tabular mt-1 flex items-center gap-2 text-xs text-text-muted">
                  {formatDuration(s.minutes)}
                  <StatusBadge status={TASK_PRIORITY_LABELS[s.priority]} />
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy === s.key}
                  aria-label={`Add to today: ${s.title}`}
                  onClick={() => void answer(s, 'accept')}
                >
                  <Plus className="size-3.5" aria-hidden />
                  Add to today
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === s.key}
                  aria-label={`Not now: ${s.title}`}
                  onClick={() => void answer(s, 'dismiss')}
                >
                  Not now
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </AiSurface>
    </section>
  );
}
