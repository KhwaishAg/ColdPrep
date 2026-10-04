import type { CalendarEvent, PrismaClient } from '@coldprep/db';
import { PROVIDER_LABELS } from '@coldprep/shared';
import type { CalendarProvider, ProviderEventInput } from './calendar/types';
import { ProviderError, type ProviderName } from './errors';
import type { TokenManager } from './tokens';

export type CalendarRegistry = Partial<Record<ProviderName, CalendarProvider>>;

/**
 * What one attempt came to. The caller (the worker's consumer) turns `RETRY` into
 * a retry with backoff and `FAILED` into a final failure.
 */
export type SyncOutcome =
  | { readonly outcome: 'SYNCED' }
  | { readonly outcome: 'SKIPPED'; readonly reason: string }
  | { readonly outcome: 'RETRY'; readonly error: ProviderError }
  | { readonly outcome: 'FAILED'; readonly message: string };

/**
 * Pushes one event to a provider calendar (FR-044, SRS 6.3).
 *
 * The rule it exists to keep: **a provider failure never changes local data.**
 * The event is already saved in ColdPrep before this runs; all this does is
 * record how the push went (`syncStatus`, `syncError`) and, on a permanent
 * failure, tell the student. It never deletes or rewrites the event itself.
 */
export class CalendarSyncRunner {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly tokens: TokenManager,
    private readonly calendars: CalendarRegistry,
  ) {}

  /** Creates or updates the provider copy of a local event. */
  async upsert(
    userId: string,
    calendarEventId: string,
    isLastAttempt: boolean,
  ): Promise<SyncOutcome> {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id: calendarEventId, userId },
    });
    if (!event) return { outcome: 'SKIPPED', reason: 'The event no longer exists.' };

    if (!event.connectedAccountId) {
      return this.fail(event, 'No calendar is connected for this event. Connect one in Settings.');
    }
    const account = await this.prisma.connectedAccount.findFirst({
      where: { id: event.connectedAccountId, userId },
    });
    if (!account || account.status !== 'CONNECTED') {
      return this.fail(event, new ProviderError(account?.provider ?? 'GOOGLE', 'AUTH').userMessage);
    }
    const calendar = this.calendars[account.provider];
    if (!calendar)
      return this.fail(event, new ProviderError(account.provider, 'CONFIG').userMessage);

    try {
      const accessToken = await this.tokens.accessTokenFor(account.id, userId);
      const input = toProviderInput(event);

      let result;
      if (event.providerEventId && event.provider === account.provider) {
        try {
          result = await calendar.updateEvent(accessToken, event.providerEventId, input);
        } catch (error) {
          // Deleted on the provider side since: put it back rather than fail.
          if (error instanceof ProviderError && (error.status === 404 || error.status === 410)) {
            result = await calendar.createEvent(accessToken, input);
          } else {
            throw error;
          }
        }
      } else {
        result = await calendar.createEvent(accessToken, input);
      }

      await this.prisma.calendarEvent.update({
        where: { id: event.id },
        data: {
          provider: account.provider,
          providerEventId: result.providerEventId,
          providerCalendarId: result.providerCalendarId,
          syncStatus: 'SYNCED',
          syncError: null,
          lastSyncedAt: new Date(),
        },
      });
      return { outcome: 'SYNCED' };
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.kind === 'AUTH') await this.tokens.markNeedsReconnect(account.id, account.provider);
      if (error.retryable && !isLastAttempt) return { outcome: 'RETRY', error };
      return this.fail(event, error.userMessage, account.provider);
    }
  }

  /**
   * Removes the provider copy after the local event is gone. Takes the ids rather
   * than the event, because by now the row may not exist.
   */
  async remove(
    userId: string,
    target: { connectedAccountId: string; providerEventId: string },
    isLastAttempt: boolean,
  ): Promise<SyncOutcome> {
    const account = await this.prisma.connectedAccount.findFirst({
      where: { id: target.connectedAccountId, userId },
    });
    // Disconnected since: nothing can be done, and the local side is already right.
    if (!account || account.status !== 'CONNECTED') {
      return { outcome: 'SKIPPED', reason: 'That calendar is no longer connected.' };
    }
    const calendar = this.calendars[account.provider];
    if (!calendar) return { outcome: 'SKIPPED', reason: 'That calendar is not available.' };

    try {
      const accessToken = await this.tokens.accessTokenFor(account.id, userId);
      await calendar.deleteEvent(accessToken, target.providerEventId);
      return { outcome: 'SYNCED' };
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.kind === 'AUTH') await this.tokens.markNeedsReconnect(account.id, account.provider);
      if (error.retryable && !isLastAttempt) return { outcome: 'RETRY', error };
      return { outcome: 'FAILED', message: error.userMessage };
    }
  }

  /** Records a permanent failure on the event and tells the student. */
  private async fail(
    event: CalendarEvent,
    message: string,
    provider: ProviderName = 'GOOGLE',
  ): Promise<SyncOutcome> {
    await this.prisma.$transaction([
      this.prisma.calendarEvent.update({
        where: { id: event.id },
        data: { syncStatus: 'FAILED', syncError: message },
      }),
      this.prisma.notification.create({
        data: {
          userId: event.userId,
          title: `Could not add "${event.title}" to ${PROVIDER_LABELS[provider].calendar}`,
          body: `${message} It is still saved in ColdPrep.`,
          href: '/calendar',
          category: event.category,
        },
      }),
    ]);
    return { outcome: 'FAILED', message };
  }
}

export function toProviderInput(event: CalendarEvent): ProviderEventInput {
  return {
    title: event.title,
    description: event.description ?? undefined,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    isAllDay: event.isAllDay,
    timezone: event.timezone,
    location: event.location ?? undefined,
    meetingUrl: event.meetingUrl ?? undefined,
  };
}
