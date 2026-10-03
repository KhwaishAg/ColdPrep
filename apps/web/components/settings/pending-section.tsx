import * as React from 'react';
import { cn } from '@/lib/utils';
import { Section } from '@/components/layout/section';

/**
 * A settings section whose feature arrives in a later step.
 *
 * UI §30 lists eight sections, and showing all eight from the start means the
 * page never sprouts a heading the student has not seen before. Saying which
 * step builds it — and what it will do — is more honest than a greyed-out
 * toggle that looks broken.
 */
export function PendingSection({
  title,
  iconName,
  step,
  description,
  detail,
  tone = 'neutral',
}: {
  title: string;
  iconName: string;
  step: string;
  description: string;
  detail: string;
  tone?: 'neutral' | 'danger';
}): React.ReactElement {
  return (
    <Section
      title={title}
      iconName={iconName}
      action={
        <span className="rounded-chip bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
          Step {step}
        </span>
      }
    >
      <div className="flex flex-col gap-1 px-4 py-3.5">
        <p className={cn('text-[13px]', tone === 'danger' ? 'text-tone-danger' : 'text-text')}>
          {description}
        </p>
        <p className="text-xs leading-relaxed text-text-secondary">{detail}</p>
      </div>
    </Section>
  );
}
