'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/shared/icon';
import { NAV_FOOTER, NAV_GROUPS, type NavItem, isActivePath } from './nav-config';
import { BrandRow } from './brand';
import { ThemeToggle } from './theme-toggle';
import { UserAvatar } from '@/components/shared/company-avatar';

/**
 * The sidebar (UI 7).
 *
 * Full height, 240px, and it owns the whole left edge — the page header lives
 * inside the content column rather than in a bar above both. That is a
 * deliberate departure from the UI 6 diagram, recorded in docs/DECISIONS.md:
 * it gives navigation a single uninterrupted column and lets each page's header
 * scroll with its own content, which is what makes a dense table feel like one
 * object instead of two.
 *
 * The active item gets four signals at once — tinted surface, a 2px accent
 * rule, a coloured icon and medium-weight text — because UI 46 does not allow
 * state to rest on colour alone, and that applies to navigation too.
 */
export function Sidebar({ className }: { className?: string }): React.ReactElement {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className={cn('flex h-full w-sidebar flex-col border-r border-border bg-surface', className)}
    >
      <BrandRow className="border-b border-border" />

      <div className="flex-1 overflow-y-auto py-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mb-4 last:mb-0">
            <h2 className="eyebrow px-4 pb-1.5">{group.label}</h2>
            <ul className="flex flex-col gap-px px-2">
              {group.items.map((item) => (
                <li key={item.href}>
                  <SidebarLink item={item} active={isActivePath(pathname, item.href)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-border px-2 py-2">
        <ul className="flex flex-col gap-px">
          {NAV_FOOTER.map((item) => (
            <li key={item.href}>
              <SidebarLink item={item} active={isActivePath(pathname, item.href)} />
            </li>
          ))}
        </ul>
      </div>

      <AccountRow />
    </nav>
  );
}

function SidebarLink({ item, active }: { item: NavItem; active: boolean }): React.ReactElement {
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-8 items-center gap-2.5 rounded-control px-2.5',
        'transition-ui text-[13px]',
        'focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ring',
        active
          ? 'bg-accent-surface font-medium text-text'
          : 'font-normal text-text-secondary hover:bg-surface-hover hover:text-text',
      )}
    >
      {/* The accent rule. Inside the tinted surface, so it reads as one shape. */}
      {active ? (
        <span
          aria-hidden
          className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-primary"
        />
      ) : null}

      {item.showIcon ? (
        <Icon
          name={item.iconName}
          className={cn(
            'transition-ui size-4 shrink-0',
            active ? 'text-primary' : 'text-text-muted group-hover:text-text-secondary',
          )}
        />
      ) : (
        <span aria-hidden className="size-4 shrink-0" />
      )}

      <span className="truncate">{item.label}</span>
    </Link>
  );
}

/**
 * The account row at the very bottom.
 *
 * The real user arrives with authentication in step 1.1; until then this shows
 * the seeded demo account, which is what the API's development stand-in runs
 * as, so the two agree rather than the UI inventing a name.
 */
function AccountRow(): React.ReactElement {
  return (
    <div className="flex h-14 items-center gap-2 border-t border-border px-3">
      <UserAvatar name="Demo Student" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-xs font-medium text-text">Demo Student</span>
        <span className="truncate text-[11px] text-text-muted">Sample account</span>
      </div>
      <ThemeToggle />
    </div>
  );
}
