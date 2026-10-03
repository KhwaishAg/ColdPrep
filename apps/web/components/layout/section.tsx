import * as React from 'react';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/shared/icon';

/**
 * The block every screen is built from.
 *
 * One surface, a 40px header rail, and hairline-separated rows inside. This is
 * the answer to two things UI 2 asks for and one it forbids: strong hierarchy
 * and compact density, without cards inside cards. A sub-grouping becomes
 * another row rather than another card.
 *
 *   ┌───────────────────────────────────────────────┐
 *   │ ◷ Upcoming                      5 · View all  │  header rail, 40px
 *   ├───────────────────────────────────────────────┤
 *   │ row                                           │  hairline between rows
 *   │ row                                           │
 *   └───────────────────────────────────────────────┘
 */
export interface SectionProps extends React.ComponentProps<'section'> {
  title: string;
  /** Lucide icon name (UI 32), resolved through the registry. */
  iconName?: string;
  /** A count or short qualifier shown beside the title, in muted text. */
  meta?: string;
  /** Right side of the header rail: a link, a filter, a small button. */
  action?: React.ReactNode;
  /** One line under the title, for a section whose purpose needs a word. */
  description?: string;
  /**
   * Row padding is applied by the rows, not the section, so a table or a list
   * can sit flush against the edges. Set `padded` for free-form content.
   */
  padded?: boolean;
}

export function Section({
  title,
  iconName,
  meta,
  action,
  description,
  padded = false,
  className,
  children,
  ...props
}: SectionProps): React.ReactElement {
  const headingId = React.useId();

  return (
    <section
      aria-labelledby={headingId}
      className={cn('rounded-card border border-border bg-surface', className)}
      {...props}
    >
      <header
        className={cn(
          'flex min-h-10 items-center gap-2 border-b border-border px-4',
          description && 'min-h-auto flex-col items-start gap-0.5 py-2.5',
        )}
      >
        <div className="flex w-full min-w-0 items-center gap-2">
          {iconName ? <Icon name={iconName} className="size-4 shrink-0 text-text-muted" /> : null}
          <h2 id={headingId} className="truncate text-[13px] font-semibold text-text">
            {title}
          </h2>
          {meta ? <span className="tabular shrink-0 text-xs text-text-muted">{meta}</span> : null}
          {action ? <div className="ml-auto flex shrink-0 items-center gap-1">{action}</div> : null}
        </div>
        {description ? <p className="text-xs text-text-secondary">{description}</p> : null}
      </header>

      <div className={cn(padded && 'p-4')}>{children}</div>
    </section>
  );
}

/**
 * The row inside a section. `interactive` makes the whole row a target, which
 * is what keeps core actions inside three steps (NFR-011) — the row is the
 * link, not a chevron at the end of it.
 */
export function SectionRow({
  className,
  interactive = false,
  ...props
}: React.ComponentProps<'div'> & { interactive?: boolean }): React.ReactElement {
  return (
    <div
      className={cn(
        'flex items-center gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0',
        interactive && 'transition-ui cursor-pointer hover:bg-surface-hover',
        className,
      )}
      {...props}
    />
  );
}

/** Groups sections into the page's vertical rhythm. */
export function SectionStack({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return <div className={cn('flex flex-col gap-4', className)} {...props} />;
}
