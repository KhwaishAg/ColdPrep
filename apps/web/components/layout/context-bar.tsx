'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarClock, ChevronRight, Menu, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Kbd } from '@/components/ui/badge';
import { UserAvatar } from '@/components/shared/company-avatar';
import { useSession } from '@/lib/auth-client';
import { Skeleton } from '@/components/shared/skeleton';
import { navItemForPath } from '@/components/navigation/nav-config';
import { useShortcutLabel } from '@/lib/client-only';
import { useApiResource } from '@/lib/use-api-resource';
import { countdown } from '@/lib/format';
import { NotificationBell } from './notification-bell';

/**
 * The bar at the top of the content column (UI 8).
 *
 * Everything UI 8 asks for — breadcrumb on the left; search, notifications, a
 * calendar indicator and the avatar on the right — but inside the content
 * column rather than spanning the window, which is what lets the sidebar run
 * full height. The deviation is recorded in docs/DECISIONS.md.
 *
 * The search control is a real target, not an icon: it shows the word and the
 * shortcut, because a keyboard-first product should teach its own shortcut
 * rather than hide it. The palette itself arrives in step 1.4, so the control
 * is wired to a handler the shell supplies.
 */
export interface ContextBarProps {
  /** Opens the command palette. Supplied by the shell. */
  onOpenSearch?: () => void;
  /** Opens the navigation sheet on tablet and mobile (UI 34). */
  onOpenNav?: () => void;
  className?: string;
}

export function ContextBar({
  onOpenSearch,
  onOpenNav,
  className,
}: ContextBarProps): React.ReactElement {
  const pathname = usePathname();
  const current = navItemForPath(pathname);
  const { data: session } = useSession();
  const shortcut = useShortcutLabel();

  return (
    <header
      className={cn(
        'sticky top-0 z-30 flex h-bar items-center gap-2 border-border bg-bg/85',
        'border-b px-4 backdrop-blur-sm lg:px-6',
        className,
      )}
    >
      {/*
        Tablet and mobile: the sidebar collapses behind this (UI 34).

        The button is wrapped in a navigation landmark on purpose. Between the
        md and lg breakpoints the sidebar is `display: none` and the bottom bar
        is hidden, and the sheet is not mounted until it opens — so without this
        the page would have no navigation landmark at all at tablet width, and
        a screen-reader user would have nothing to jump to (UI 46).
      */}
      <nav aria-label="Main" className="shrink-0 lg:hidden">
        <button
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          className={cn(
            'transition-ui text-text-secondary hover:bg-surface-hover hover:text-text',
            'flex size-8 shrink-0 items-center justify-center rounded-control',
            'focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <Menu className="size-4" aria-hidden />
        </button>
      </nav>

      <Breadcrumb current={current?.title ?? current?.label ?? titleFromPath(pathname)} />

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          className={cn(
            'group text-text-muted hover:border-text-muted/40 hover:text-text-secondary',
            'transition-ui flex h-8 items-center gap-2 rounded-control border border-border bg-surface',
            'pr-1.5 pl-2.5 focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <Search className="size-3.5" aria-hidden />
          <span className="hidden text-xs sm:inline">Search</span>
          <Kbd className="hidden sm:inline-flex">{shortcut}</Kbd>
        </button>

        <CalendarIndicator />

        <NotificationBell />

        {/* Below lg the sidebar is hidden, so this is the only place the
            signed-in student appears. */}
        <Link href="/settings" className="lg:hidden" aria-label="Your account">
          <UserAvatar name={session?.user?.name ?? ''} imageUrl={session?.user?.image} />
        </Link>
      </div>
    </header>
  );
}

/**
 * Turns an unmapped path into a readable title, e.g. `/design-system` into
 * "Design system". Only reached by routes outside the navigation map; showing
 * the product name twice would read as a bug.
 */
const EXTRA_TITLES: Record<string, string> = { profile: 'My Placement Profile' };

function titleFromPath(pathname: string): string {
  const last = pathname.split('/').filter(Boolean).at(-1);
  if (!last) return 'ColdPrep';
  if (EXTRA_TITLES[last]) return EXTRA_TITLES[last];
  const spaced = last.replace(/-/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * UI 8 asks for a page title or breadcrumb. The trail is one level deep for
 * now; detail pages add their own segment from step 1.3 onward.
 */
function Breadcrumb({ current }: { current: string }): React.ReactElement {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link
        href="/dashboard"
        className="transition-ui hidden text-xs text-text-muted hover:text-text-secondary sm:inline"
      >
        ColdPrep
      </Link>
      <ChevronRight className="hidden size-3 shrink-0 text-text-muted sm:block" aria-hidden />
      <span className="truncate text-[13px] font-medium text-text">{current}</span>
    </nav>
  );
}

/**
 * UI 8's calendar indicator: the next thing on the calendar, at a glance. A link
 * to the calendar, so the answer to "what is next?" is one click from anywhere.
 */
function CalendarIndicator(): React.ReactElement {
  const upcoming = useApiResource<{ id: string; title: string; startsAt: string }[]>(
    '/calendar/events/upcoming?limit=1',
  );
  const next = upcoming.data?.[0];
  return (
    <Link
      href="/calendar"
      className="transition-ui hidden h-8 max-w-56 items-center gap-2 rounded-control border border-border bg-surface px-2.5 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring md:flex"
      title="Your next scheduled event"
    >
      <CalendarClock className="size-3.5 shrink-0 text-text-muted" aria-hidden />
      {upcoming.status === 'loading' ? (
        <Skeleton className="h-2.5 w-16" />
      ) : next ? (
        <span className="truncate text-xs text-text-secondary">
          <span className="font-medium text-text">{next.title}</span> ·{' '}
          {countdown(new Date(next.startsAt))}
        </span>
      ) : (
        <span className="text-xs text-text-muted">Nothing scheduled</span>
      )}
    </Link>
  );
}
