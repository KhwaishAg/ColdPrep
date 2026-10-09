import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * The header every page opens with.
 *
 * UI 5 reserves weight 800 for major page headings and nothing else, so this is
 * the only place in the product that uses it. UI 2 also rules out oversized
 * headings — so it is 20px at 800 rather than 32px, which reads as emphasis
 * without taking a quarter of the viewport.
 *
 * Deliberately not "Welcome back, User!", which UI 2 names as a thing to avoid.
 * The subtitle says something true about the state of the season instead.
 */
export interface PageHeaderProps {
  title: string;
  /** One line of real information, not a greeting (UI 40). */
  subtitle?: string;
  /** Primary and secondary actions for this page. */
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: PageHeaderProps): React.ReactElement {
  return (
    <div className={cn('mb-5 flex flex-wrap items-start gap-x-4 gap-y-3', className)}>
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <h1>{title}</h1>
        {subtitle ? (
          <p className="text-[13px] leading-relaxed text-text-secondary">{subtitle}</p>
        ) : null}
      </div>

      {actions ? <div className="flex flex-wrap items-center gap-2 pt-0.5">{actions}</div> : null}
    </div>
  );
}

/**
 * A placeholder for a page whose step has not been built yet.
 *
 * Phase 0 routes every sidebar entry to a real page, and this is what those
 * pages say. It names the step that fills it in rather than showing an empty
 * screen or invented content — UI 43 is explicit about not creating fake data,
 * and a route that lies about being finished is worse than one that waits.
 */
export function PendingScreen({
  title,
  subtitle,
  step,
  covers,
}: {
  title: string;
  subtitle: string;
  /** Build step that implements this screen, e.g. "2.3". */
  step: string;
  /** The spec sections this screen will satisfy. */
  covers: string;
}): React.ReactElement {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <div className="rounded-card border border-border bg-surface">
        <div className="flex flex-col items-center gap-2.5 px-6 py-16 text-center">
          <div className="flex size-9 items-center justify-center rounded-[10px] bg-surface-2 text-text-muted">
            <span className="tabular text-xs font-semibold">{step}</span>
          </div>
          <div className="flex max-w-md flex-col gap-1">
            <p className="text-[13px] font-semibold text-text">
              This screen is built in step {step}.
            </p>
            <p className="text-xs leading-relaxed text-text-secondary">
              The foundation is in place — routing, layout, tokens and the data model. {covers}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
