import type {
  CalendarEventCategory,
  CalendarSyncStatus,
  ConnectionStatus,
  IntegrationCapability,
  IntegrationProvider,
} from '@coldprep/shared';

export interface ReminderRow {
  id: string;
  remindAt: string;
  offsetMinutes: number | null;
  status: 'SCHEDULED' | 'SENT' | 'DISMISSED' | 'CANCELLED';
}

export interface CalendarEventRow {
  id: string;
  title: string;
  category: CalendarEventCategory;
  startsAt: string;
  endsAt: string | null;
  isAllDay: boolean;
  location: string | null;
  meetingUrl: string | null;
  description: string | null;
  timezone: string;
  provider: IntegrationProvider | null;
  syncStatus: CalendarSyncStatus;
  syncError: string | null;
  campusEventId: string | null;
  applicationId: string | null;
  reminders?: ReminderRow[];
  application: {
    id: string;
    opportunity: {
      title: string;
      company: { id: string; name: string; logoUrl: string | null };
    };
  } | null;
}

export interface CalendarPreferences {
  calendarAccountId: string | null;
  calendarAutoSync: boolean;
  defaultReminderOffsets: number[];
  remindersEnabled: boolean;
}

export interface ProviderConnection {
  provider: IntegrationProvider;
  name: string;
  calendarName: string;
  configured: boolean;
  revocation: 'AUTOMATIC' | 'MANUAL';
  manageUrl: string;
  account: {
    id: string;
    email: string;
    displayName: string | null;
    status: ConnectionStatus;
    capabilities: IntegrationCapability[];
    grantedScopes: string[];
    connectedAt: string;
    lastError: string | null;
  } | null;
}

export interface NotificationRow {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  category: CalendarEventCategory;
  readAt: string | null;
  createdAt: string;
}

/** The connected calendar events are pushed to, if there is a usable one. */
export function usableCalendar(connections: ProviderConnection[] | null | undefined) {
  return (
    connections?.find(
      (c) => c.account?.status === 'CONNECTED' && c.account.capabilities.includes('CALENDAR'),
    ) ?? null
  );
}
