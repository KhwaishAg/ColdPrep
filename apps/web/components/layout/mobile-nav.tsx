'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/shared/icon';
import { MOBILE_NAV, isActivePath } from '@/components/navigation/nav-config';

/**
 * UI 34: bottom navigation on mobile — Home, Today, Applications, Tasks, More.
 *
 * UI 34 also says not to simply shrink the desktop interface, so this is not a
 * narrow sidebar: it is five thumb-sized targets at the bottom edge, with the
 * remaining sections behind More. Labels stay visible; an icon-only bar makes
 * people guess.
 *
 * `env(safe-area-inset-bottom)` keeps the row clear of the iOS home indicator.
 */
export function MobileNav({ onOpenMore }: { onOpenMore: () => void }): React.ReactElement {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95',
        'pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden',
      )}
    >
      <ul className="grid grid-cols-5">
        {MOBILE_NAV.map((item) => {
          const active = isActivePath(pathname, item.href);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-14 flex-col items-center justify-center gap-1',
                  'transition-ui focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  active ? 'text-primary' : 'text-text-muted',
                )}
              >
                <Icon name={item.iconName} className="size-[18px]" />
                <span className={cn('text-[10px]', active && 'font-medium')}>{item.label}</span>
              </Link>
            </li>
          );
        })}

        <li>
          <button
            type="button"
            onClick={onOpenMore}
            className={cn(
              'flex h-14 w-full flex-col items-center justify-center gap-1 text-text-muted',
              'transition-ui focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
            )}
          >
            <MoreHorizontal className="size-[18px]" aria-hidden />
            <span className="text-[10px]">More</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
