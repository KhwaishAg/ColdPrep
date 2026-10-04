'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import * as Popover from '@radix-ui/react-popover';
import { Bell } from 'lucide-react';
import { CALENDAR_CATEGORY_LABELS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { countdown } from '@/lib/format';
import { toneClasses } from '@/lib/tones';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/shared/icon';
import type { NotificationRow } from '@/components/calendar/types';

interface NotificationList {
  items: NotificationRow[];
  unreadCount: number;
}

/**
 * The bell in the top bar (UI §8, FR-045): reminders and anything ColdPrep needs
 * to tell the student, with an unread count that is written out for screen
 * readers and never carried by the badge alone.
 *
 * It refreshes every minute, which matches how often reminders are delivered,
 * and whenever anything announces a change.
 */
export function NotificationBell(): React.ReactElement {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const list = useApiResource<NotificationList>('/notifications');
  const reload = list.reload;

  React.useEffect(() => {
    const timer = window.setInterval(reload, 60_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const unread = list.data?.unreadCount ?? 0;

  async function markRead(body: { ids?: string[]; all?: boolean }): Promise<void> {
    try {
      await apiSend('POST', '/notifications/read', body);
    } finally {
      reload();
    }
  }

  async function openNotification(n: NotificationRow): Promise<void> {
    setOpen(false);
    if (!n.readAt) await markRead({ ids: [n.id] });
    if (n.href) router.push(n.href);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          className={cn(
            'transition-ui relative text-text-secondary hover:bg-surface-hover hover:text-text',
            'flex size-8 items-center justify-center rounded-control',
            'focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <Bell className="size-4" aria-hidden />
          {unread > 0 ? (
            <span
              aria-hidden
              className="tabular absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          ) : null}
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          aria-label="Notifications"
          className="z-50 w-[min(22rem,calc(100vw-2rem))] rounded-card border border-border bg-surface-overlay shadow-overlay"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <h2 className="text-[13px] font-semibold text-text">Notifications</h2>
            {unread > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => void markRead({ all: true })}>
                Mark all read
              </Button>
            ) : null}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {list.status === 'error' ? (
              <p className="px-4 py-6 text-center text-xs text-text-secondary">
                That did not load.{' '}
                <button
                  type="button"
                  onClick={reload}
                  className="font-medium text-primary underline"
                >
                  Try again
                </button>
              </p>
            ) : (list.data?.items.length ?? 0) === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-text-secondary">
                {list.status === 'loading'
                  ? 'Loading...'
                  : 'You are all caught up. Reminders will show here.'}
              </p>
            ) : (
              <ul>
                {list.data?.items.map((n) => {
                  const category = CALENDAR_CATEGORY_LABELS[n.category];
                  return (
                    <li key={n.id} className="border-b border-border-subtle last:border-b-0">
                      <button
                        type="button"
                        onClick={() => void openNotification(n)}
                        className="transition-ui flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <Icon
                          name={category.icon}
                          className={cn('mt-0.5 size-4 shrink-0', toneClasses(category.tone).text)}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              'block text-[13px] text-text',
                              !n.readAt && 'font-semibold',
                            )}
                          >
                            {n.title}
                            {!n.readAt ? <span className="sr-only"> (unread)</span> : null}
                          </span>
                          {n.body ? (
                            <span className="block text-xs text-text-secondary">{n.body}</span>
                          ) : null}
                          <span className="tabular block text-[11px] text-text-muted">
                            {countdown(new Date(n.createdAt))}
                          </span>
                        </span>
                        {!n.readAt ? (
                          <span
                            aria-hidden
                            className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                          />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
