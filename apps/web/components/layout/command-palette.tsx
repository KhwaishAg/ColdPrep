'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import { CalendarPlus, ClipboardPlus, CornerDownLeft, Search, UserPlus } from 'lucide-react';
import { useApiResource } from '@/lib/use-api-resource';
import { Kbd } from '@/components/ui/badge';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { Icon } from '@/components/shared/icon';
import { ALL_NAV_ITEMS } from '@/components/navigation/nav-config';

export type QuickAction = 'application' | 'task' | 'event';

interface Hit {
  id: string;
  kind: 'company' | 'application' | 'opportunity' | 'contact' | 'task';
  title: string;
  subtitle: string | null;
  href: string;
  logoUrl?: string | null;
}

const KIND_LABEL: Record<Hit['kind'], string> = {
  application: 'Applications',
  company: 'Companies',
  opportunity: 'Opportunities',
  contact: 'Contacts',
  task: 'Tasks',
};
const KIND_ORDER: Hit['kind'][] = ['application', 'company', 'opportunity', 'contact', 'task'];

const itemClass =
  'flex cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2 text-[13px] text-text-secondary ' +
  'data-[selected=true]:bg-accent-surface data-[selected=true]:text-text';

/**
 * The command palette (UI §8): search companies, applications, tasks, contacts
 * and opportunities, jump to a page, or add something — all from the keyboard.
 *
 * Filtering is done by the API, not by cmdk, so results are scoped to the
 * student's own data on the server (NFR-007) and the term is a bound query
 * parameter. cmdk is used for what it is good at: roving focus, ↑↓/Enter, and
 * the dialog semantics UI §46 asks for.
 */
export function CommandPalette({
  open,
  onOpenChange,
  onQuickAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onQuickAdd: (action: QuickAction) => void;
}): React.ReactElement {
  const router = useRouter();
  const [query, setQuery] = React.useState('');
  // cmdk keeps its old highlight when results arrive asynchronously, so Enter would
  // open whatever was highlighted *before* the search. Track the highlight ourselves
  // and reset it whenever the query changes, so it follows the first result.
  const [picked, setPicked] = React.useState<string | null>(null);
  const deferred = React.useDeferredValue(query.trim());
  const results = useApiResource<Hit[]>(open ? `/search?q=${encodeURIComponent(deferred)}` : null);

  const close = (): void => {
    onOpenChange(false);
    setQuery('');
  };
  const go = (href: string): void => {
    close();
    router.push(href as never);
  };

  const hits = results.data ?? [];
  const pages = deferred
    ? ALL_NAV_ITEMS.filter((p) => p.label.toLowerCase().includes(deferred.toLowerCase())).slice(
        0,
        4,
      )
    : [];

  const firstHit = KIND_ORDER.map((k) => hits.find((h) => h.kind === k)).find(Boolean);
  const firstValue = deferred
    ? firstHit
      ? `${firstHit.kind}-${firstHit.id}`
      : pages[0]
        ? `page-${pages[0].href}`
        : ''
    : 'action-application';

  const actions: { key: QuickAction; label: string; Icon: typeof Search }[] = [
    { key: 'application', label: 'Add application', Icon: UserPlus },
    { key: 'task', label: 'Add task', Icon: ClipboardPlus },
    { key: 'event', label: 'Add event', Icon: CalendarPlus },
  ];

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-label="Search"
          className="fixed top-[15vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-card border border-border bg-surface-overlay shadow-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <Dialog.Title className="sr-only">Search ColdPrep</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search your companies, applications, tasks and contacts, or jump to a page.
          </Dialog.Description>

          <Command
            shouldFilter={false}
            label="Search"
            value={picked ?? firstValue}
            onValueChange={setPicked}
          >
            <div className="flex items-center gap-2.5 border-b border-border px-3.5">
              <Search className="size-4 shrink-0 text-text-muted" aria-hidden />
              <Command.Input
                value={query}
                onValueChange={(value) => {
                  setQuery(value);
                  setPicked(null);
                }}
                autoFocus
                placeholder="Search anything..."
                className="h-12 w-full bg-transparent text-sm text-text outline-none placeholder:text-text-muted"
              />
            </div>

            <Command.List className="max-h-[50vh] overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-xs text-text-secondary">
                {results.status === 'loading'
                  ? 'Searching...'
                  : 'Nothing matches that. Try a company or role.'}
              </Command.Empty>

              {!deferred ? (
                <Command.Group
                  heading="Add"
                  className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5"
                >
                  {actions.map(({ key, label, Icon }) => (
                    <Command.Item
                      key={key}
                      value={`action-${key}`}
                      onSelect={() => {
                        close();
                        onQuickAdd(key);
                      }}
                      className={itemClass}
                    >
                      <Icon className="size-4" aria-hidden />
                      {label}
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}

              {!deferred && hits.length > 0 ? (
                <Command.Group
                  heading="Recent"
                  className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5"
                >
                  {hits.map((hit) => (
                    <HitItem key={`${hit.kind}-${hit.id}`} hit={hit} onGo={go} />
                  ))}
                </Command.Group>
              ) : null}

              {deferred
                ? KIND_ORDER.map((kind) => {
                    const group = hits.filter((h) => h.kind === kind);
                    return group.length > 0 ? (
                      <Command.Group
                        key={kind}
                        heading={KIND_LABEL[kind]}
                        className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5"
                      >
                        {group.map((hit) => (
                          <HitItem key={`${hit.kind}-${hit.id}`} hit={hit} onGo={go} />
                        ))}
                      </Command.Group>
                    ) : null;
                  })
                : null}

              {pages.length > 0 ? (
                <Command.Group
                  heading="Go to"
                  className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5"
                >
                  {pages.map((page) => (
                    <Command.Item
                      key={page.href}
                      value={`page-${page.href}`}
                      onSelect={() => go(page.href)}
                      className={itemClass}
                    >
                      <Icon name={page.iconName} className="size-4" />
                      {page.label}
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>

            <div className="flex items-center gap-3 border-t border-border px-3.5 py-2 text-[11px] text-text-muted">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> Navigate
              </span>
              <span className="flex items-center gap-1">
                <Kbd>
                  <CornerDownLeft className="size-2.5" aria-hidden />
                </Kbd>{' '}
                Open
              </span>
              <span className="ml-auto flex items-center gap-1">
                <Kbd>Esc</Kbd> Close
              </span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function HitItem({ hit, onGo }: { hit: Hit; onGo: (href: string) => void }): React.ReactElement {
  return (
    <Command.Item
      value={`${hit.kind}-${hit.id}`}
      onSelect={() => onGo(hit.href)}
      className={itemClass}
    >
      <CompanyAvatar name={hit.title} logoUrl={hit.logoUrl} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-text">{hit.title}</span>
        {hit.subtitle ? (
          <span className="block truncate text-xs text-text-muted">{hit.subtitle}</span>
        ) : null}
      </span>
    </Command.Item>
  );
}
