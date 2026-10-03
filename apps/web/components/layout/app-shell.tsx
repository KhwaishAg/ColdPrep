'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Sidebar } from '@/components/navigation/sidebar';
import { ContextBar } from './context-bar';
import { MobileNav } from './mobile-nav';
import { NavSheet } from './nav-sheet';

/**
 * The application shell (UI 6, UI 34).
 *
 * Layout at three widths:
 *
 *   desktop (lg+)  240px sidebar, full height, plus a content column
 *   tablet (md)    sidebar collapsed behind the context bar's menu button
 *   mobile         same, plus the bottom navigation bar
 *
 * The content column scrolls, not the document, so the context bar stays put
 * and the sidebar never moves — on a dense table that is the difference
 * between a product and a web page.
 *
 * UI 6 caps content at 1440px. The cap is on the inner wrapper, not the
 * column, so the background still fills a wide monitor while the content stays
 * readable.
 */
export function AppShell({ children }: { children: React.ReactNode }): React.ReactElement {
  const [navOpen, setNavOpen] = React.useState(false);

  // ⌘K / Ctrl K. The palette itself is step 1.4; this is the binding it will
  // hang off, registered once at the shell so no page has to repeat it.
  const [searchOpen, setSearchOpen] = React.useState(false);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-full bg-bg">
      {/* UI 46: the first stop for a keyboard user, past the whole sidebar. */}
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
        <ContextBar onOpenNav={() => setNavOpen(true)} onOpenSearch={() => setSearchOpen(true)} />

        <main id="main" className="flex-1 overflow-y-auto">
          {/* The bottom padding clears the mobile navigation bar. */}
          <div className="mx-auto w-full max-w-content px-4 py-5 pb-24 md:pb-8 lg:px-6">
            {children}
          </div>
        </main>
      </div>

      <MobileNav onOpenMore={() => setNavOpen(true)} />

      {/*
        The command palette lands in step 1.4 (UI 8). The shortcut and its state
        live here now so the binding is part of the shell rather than bolted on
        later; until then the shortcut is a no-op rather than a broken dialog.
      */}
      <SearchPlaceholder open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

/**
 * Stands in for the command palette until step 1.4.
 *
 * It says what it is instead of pretending to search, because a palette that
 * opens and returns nothing reads as a bug.
 */
function SearchPlaceholder({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.ReactElement | null {
  React.useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(onClose, 2400);
    return () => window.clearTimeout(timer);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="status"
      className={cn(
        'fixed bottom-5 left-1/2 z-50 border-border bg-surface text-text-secondary',
        '-translate-x-1/2 animate-in rounded-card border shadow-overlay fade-in-0 slide-in-from-bottom-2',
        'px-3.5 py-2.5 text-xs duration-200',
      )}
    >
      Search arrives with the dashboard in the next step.
    </div>
  );
}
