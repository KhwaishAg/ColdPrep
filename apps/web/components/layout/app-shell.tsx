'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { useApiResource } from '@/lib/use-api-resource';
import { Sidebar } from '@/components/navigation/sidebar';
import { AddApplicationDialog } from '@/components/applications/add-application-dialog';
import type { CompanyListRow } from '@/components/applications/types';
import { QuickEventDialog, QuickTaskDialog } from '@/components/dashboard/quick-add-dialogs';
import { CommandPalette, type QuickAction } from './command-palette';
import { ContextBar } from './context-bar';
import { MobileNav } from './mobile-nav';
import { NavSheet } from './nav-sheet';

/**
 * The application shell (UI §6, §34).
 *
 * Layout at three widths:
 *
 *   desktop (lg+)  240px sidebar, full height, plus a content column
 *   tablet (md)    sidebar collapsed behind the context bar's menu button
 *   mobile         same, plus the bottom navigation bar
 *
 * The content column scrolls, not the document, so the context bar stays put and
 * the sidebar never moves. UI §6 caps content at 1440px; the cap is on the inner
 * wrapper so the background still fills a wide monitor.
 *
 * The shell also owns the command palette and the quick-add dialogs, so Ctrl/⌘ K
 * works on every screen and an application, task or event can be added from
 * anywhere in no more than three steps (NFR-011).
 */
export function AppShell({ children }: { children: React.ReactNode }): React.ReactElement {
  const [navOpen, setNavOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [quick, setQuick] = React.useState<QuickAction | null>(null);

  // The company list is only needed by the application dialog, so only fetch it then.
  const companies = useApiResource<CompanyListRow[]>(quick === 'application' ? '/companies' : null);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-full bg-bg">
      {/* UI §46: the first stop for a keyboard user, past the whole sidebar. */}
      <a
        href="#main"
        className={cn(
          'sr-only rounded-control border border-border bg-surface px-3 py-2 text-sm text-text',
          'focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50',
        )}
      >
        Skip to content
      </a>

      <Sidebar className="hidden shrink-0 lg:flex" />
      <NavSheet open={navOpen} onOpenChange={setNavOpen} />

      <div className="flex min-w-0 flex-1 flex-col">
        <ContextBar onOpenNav={() => setNavOpen(true)} onOpenSearch={() => setPaletteOpen(true)} />

        <main id="main" className="flex-1 overflow-y-auto">
          {/* The bottom padding clears the mobile navigation bar. */}
          <div className="mx-auto w-full max-w-content px-4 py-5 pb-24 md:pb-8 lg:px-6">
            {children}
          </div>
        </main>
      </div>

      <MobileNav onOpenMore={() => setNavOpen(true)} />

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onQuickAdd={setQuick} />

      <AddApplicationDialog
        open={quick === 'application'}
        onOpenChange={(o) => !o && setQuick(null)}
        companies={companies.data ?? []}
        onCreated={() => window.dispatchEvent(new Event('coldprep:changed'))}
      />
      <QuickTaskDialog open={quick === 'task'} onOpenChange={(o) => !o && setQuick(null)} />
      <QuickEventDialog
        open={quick === 'event'}
        onOpenChange={(o) => !o && setQuick(null)}
        onCreated={() => window.dispatchEvent(new Event('coldprep:changed'))}
      />
    </div>
  );
}
