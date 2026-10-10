'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronsUpDown, LogOut, Settings as SettingsIcon, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { signOut, useSession } from '@/lib/auth-client';
import { UserAvatar } from '@/components/shared/company-avatar';
import { ThemeToggle } from './theme-toggle';
import { Skeleton } from '@/components/shared/skeleton';

/**
 * The signed-in student at the foot of the sidebar (UI §7), and the one place
 * sign-out lives.
 *
 * Sign-out does a full navigation rather than a client-side push: the session
 * cookie is gone, every cached server component is now stale, and a hard
 * reload is the honest way to drop all of it.
 */
export function AccountRow(): React.ReactElement {
  const router = useRouter();
  const { data: session, isPending } = useSession();
  const [signingOut, setSigningOut] = React.useState(false);

  async function handleSignOut(): Promise<void> {
    setSigningOut(true);
    await signOut();
    router.push('/sign-in');
    router.refresh();
  }

  if (isPending) {
    return (
      <div className="flex h-14 items-center gap-2 border-t border-border px-3">
        <Skeleton className="size-7 rounded-full" />
        <div className="flex flex-1 flex-col gap-1">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="h-2 w-32 opacity-70" />
        </div>
        {/* The theme toggle does not depend on who is signed in, so it must not
            vanish while the session loads. */}
        <ThemeToggle />
      </div>
    );
  }

  const user = session?.user;
  if (!user) {
    return (
      <div className="flex h-14 items-center border-t border-border px-3">
        <Link
          href="/sign-in"
          className="text-[13px] font-medium text-link underline underline-offset-2"
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-14 items-center gap-1 border-t border-border px-2">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          className={cn(
            'transition-ui flex min-w-0 flex-1 items-center gap-2 rounded-control px-1.5 py-1.5',
            'hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <UserAvatar name={user.name} imageUrl={user.image} />
          <span className="flex min-w-0 flex-1 flex-col items-start">
            <span className="w-full truncate text-xs font-medium text-text">{user.name}</span>
            <span className="w-full truncate text-[11px] text-text-muted">{user.email}</span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-text-muted" aria-hidden />
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side="top"
            align="start"
            sideOffset={6}
            className={cn(
              'z-50 min-w-56 rounded-card border border-border bg-surface-overlay p-1 shadow-overlay',
              'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            )}
          >
            <DropdownMenu.Item asChild>
              <Link
                href="/profile"
                className="transition-ui flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-[13px] text-text-secondary outline-none hover:bg-surface-hover hover:text-text data-[highlighted]:bg-surface-hover data-[highlighted]:text-text"
              >
                <UserRound className="size-4" aria-hidden />
                Placement profile
              </Link>
            </DropdownMenu.Item>

            <DropdownMenu.Item asChild>
              <Link
                href="/settings"
                className="transition-ui flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-[13px] text-text-secondary outline-none hover:bg-surface-hover hover:text-text data-[highlighted]:bg-surface-hover data-[highlighted]:text-text"
              >
                <SettingsIcon className="size-4" aria-hidden />
                Settings
              </Link>
            </DropdownMenu.Item>

            <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />

            <DropdownMenu.Item
              onSelect={() => void handleSignOut()}
              disabled={signingOut}
              className="transition-ui flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-[13px] text-text-secondary outline-none hover:bg-surface-hover hover:text-text data-[highlighted]:bg-surface-hover data-[highlighted]:text-text"
            >
              <LogOut className="size-4" aria-hidden />
              {signingOut ? 'Signing out...' : 'Sign out'}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <ThemeToggle />
    </div>
  );
}
