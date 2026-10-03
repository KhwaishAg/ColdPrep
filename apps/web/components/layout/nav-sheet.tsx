'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/shared/icon';
import { NAV_FOOTER, NAV_GROUPS, isActivePath } from '@/components/navigation/nav-config';
import { BrandRow } from '@/components/navigation/brand';
import { ThemeToggle } from '@/components/navigation/theme-toggle';

/**
 * The collapsed navigation for tablet and mobile (UI 34).
 *
 * A Radix dialog rather than a hand-rolled drawer, which gives focus trapping,
 * restore-on-close, Escape and the `aria-modal` wiring for free — all of which
 * UI 46 asks for under accessible dialogs.
 *
 * It closes on navigation. A sheet left open over the page the student just
 * asked for is a small thing that feels broken.
 */
export function NavSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const pathname = usePathname();

  React.useEffect(() => {
    onOpenChange(false);
    // Intentionally keyed on pathname only: this closes the sheet after a
    // navigation, and including the callback would re-close it on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn(
            'fixed inset-0 z-50 bg-black/40',
            'data-[state=closed]:animate-out data-[state=open]:animate-in',
            'duration-200 data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          )}
        />
        <Dialog.Content
          className={cn(
            'fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-border bg-surface-overlay',
            'data-[state=closed]:animate-out data-[state=open]:animate-in',
            'duration-200 data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left',
          )}
        >
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>

          <div className="flex items-center border-b border-border">
            <BrandRow className="flex-1" />
            <Dialog.Close
              aria-label="Close navigation"
              className="transition-ui mr-2 flex size-8 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
            >
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto py-3">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="mb-4 last:mb-0">
                <h3 className="eyebrow px-4 pb-1.5">{group.label}</h3>
                <ul className="flex flex-col gap-px px-2">
                  {group.items.map((item) => {
                    const active = isActivePath(pathname, item.href);

                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'transition-ui flex h-10 items-center gap-2.5 rounded-control px-2.5 text-sm',
                            active
                              ? 'bg-accent-surface font-medium text-text'
                              : 'text-text-secondary hover:bg-surface-hover',
                          )}
                        >
                          <Icon
                            name={item.iconName}
                            className={cn('size-4', active ? 'text-primary' : 'text-text-muted')}
                          />
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1 border-t border-border px-2 py-2">
            <ul className="flex flex-1 flex-col gap-px">
              {NAV_FOOTER.map((item) => {
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="transition-ui flex h-10 items-center gap-2.5 rounded-control px-2.5 text-sm text-text-secondary hover:bg-surface-hover"
                    >
                      <Icon name={item.iconName} className="size-4 text-text-muted" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <ThemeToggle className="self-end" />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
