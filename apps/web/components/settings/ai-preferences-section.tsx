'use client';

import * as React from 'react';
import * as Switch from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';
import { Section, SectionRow } from '@/components/layout/section';
import { AiMark } from '@/components/ai/ai-mark';
import { apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { toast } from '@/components/shared/toaster';
import { Skeleton } from '@/components/shared/skeleton';

interface AiStatus {
  configured: boolean;
  enabled: boolean;
  suggestPlans: boolean;
}

/**
 * UI §30 → AI Preferences.
 *
 * Plain switches with plain consequences. "Off" really means off: the API and
 * the worker both check it before any profile text is sent to a model, so this
 * is a control, not a label (NFR-009).
 */
export function AiPreferencesSection(): React.ReactElement {
  const status = useApiResource<AiStatus>('/me/ai-status');
  const [saving, setSaving] = React.useState<string | null>(null);

  async function set(key: 'aiEnabled' | 'aiSuggestPlans', value: boolean): Promise<void> {
    setSaving(key);
    try {
      await apiSend('PATCH', '/me/profile/ai-preferences', { [key]: value });
      status.reload();
    } catch {
      toast.error('Could not save that. Try again.');
    } finally {
      setSaving(null);
    }
  }

  return (
    <Section
      title="AI Preferences"
      iconName="Sparkles"
      description="What ColdPrep is allowed to do with a model on your behalf."
    >
      {!status.data ? (
        <SectionRow>
          <Skeleton className="h-9 w-full" />
        </SectionRow>
      ) : (
        <>
          {!status.data.configured ? (
            <SectionRow className="items-start">
              <p className="text-xs leading-relaxed text-text-secondary">
                No AI model is connected to this installation yet, so nothing below is active. Your
                profile and everything else work without it.
              </p>
            </SectionRow>
          ) : null}

          <PreferenceRow
            id="ai-enabled"
            title="Use AI to read and draft"
            body="Reading your resume and drafting outreach. Drafts only ever use the profile you approved, and nothing is sent without you confirming it."
            checked={status.data.enabled}
            disabled={saving === 'aiEnabled'}
            onChange={(v) => void set('aiEnabled', v)}
          />
          <PreferenceRow
            id="ai-plans"
            title="Suggest preparation plans and tasks"
            body="Suggestions built from your upcoming events and the weak spots you have recorded. You can change or delete any of them."
            checked={status.data.suggestPlans}
            disabled={saving === 'aiSuggestPlans' || !status.data.enabled}
            onChange={(v) => void set('aiSuggestPlans', v)}
          />

          <SectionRow className="items-start">
            <AiMark label="How you will know" />
            <p className="text-xs leading-relaxed text-text-secondary">
              Anything a model wrote carries this mark and a tinted background, so it is always
              clear what you wrote and what was suggested.
            </p>
          </SectionRow>
        </>
      )}
    </Section>
  );
}

function PreferenceRow({
  id,
  title,
  body,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  title: string;
  body: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}): React.ReactElement {
  return (
    <SectionRow className="items-start gap-4">
      <div className="flex flex-1 flex-col gap-0.5">
        <label htmlFor={id} className="text-[13px] font-medium text-text">
          {title}
        </label>
        <p className="text-xs leading-relaxed text-text-secondary">{body}</p>
      </div>
      <Switch.Root
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        className={cn(
          'transition-ui relative h-5 w-9 shrink-0 rounded-full',
          checked ? 'bg-primary' : 'bg-border',
          'focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
        )}
      >
        <Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white transition-transform duration-150 data-[state=checked]:translate-x-[18px]" />
      </Switch.Root>
    </SectionRow>
  );
}
