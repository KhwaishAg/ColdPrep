import type { ApplicationStage, ReplyClassification, StatusDescriptor } from '@coldprep/shared';

export type SuggestionState = 'PENDING' | 'CONFIRMED' | 'IGNORED' | 'SUPERSEDED';

/** What the list shows about a suggestion. */
export interface SuggestionSummary {
  id: string;
  classification: ReplyClassification;
  status: SuggestionState;
  ambiguous: boolean;
  confidence: number;
}

export interface InboxStatus {
  canRead: boolean;
  account: {
    id: string;
    provider: 'GOOGLE' | 'MICROSOFT';
    accountEmail: string;
    lastSyncedAt: string | null;
    lastError: string | null;
    lastErrorAt: string | null;
  } | null;
  /** Mail is connected for sending, so reading is one permission away. */
  sendAccount: { provider: 'GOOGLE' | 'MICROSOFT'; accountEmail: string; status: string } | null;
  expired: {
    provider: 'GOOGLE' | 'MICROSOFT';
    accountEmail: string;
    lastError: string | null;
  } | null;
  pending: number;
}

export interface ThreadRow {
  id: string;
  providerThreadId: string;
  subject: string | null;
  fromEmail: string;
  fromName: string | null;
  bodyPreview: string | null;
  sentAt: string;
  matchedBy: 'THREAD' | 'DOMAIN' | null;
  isDemo: boolean;
  company: { id: string; name: string } | null;
  application: { id: string; title: string } | null;
  suggestion: SuggestionSummary | null;
}

export interface InboxList {
  tab: 'all' | 'replies' | 'interviews' | 'followups';
  counts: { all: number; replies: number; interviews: number; followups: number };
  threads: ThreadRow[];
}

export interface ThreadMessage {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  subject: string | null;
  fromEmail: string;
  fromName: string | null;
  toEmails: string[];
  bodyText: string | null;
  sentAt: string;
  matchedBy: 'THREAD' | 'DOMAIN' | null;
  isDemo: boolean;
}

export interface SuggestionDetail extends SuggestionSummary {
  messageId: string;
  rationale: string | null;
  evidence: string | null;
  suggestedStage: ApplicationStage | null;
  modelVersion: string | null;
  promptVersion: string | null;
}

export interface ThreadDetail {
  id: string;
  subject: string;
  company: { id: string; name: string } | null;
  application: { id: string; title: string; stage: ApplicationStage } | null;
  candidates: { id: string; title: string; stage: ApplicationStage }[];
  suggestion: SuggestionDetail | null;
  messages: ThreadMessage[];
}

export interface ApplicationEmailRow {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  providerThreadId: string;
  subject: string | null;
  fromEmail: string;
  fromName: string | null;
  toEmails: string[];
  bodyText: string | null;
  sentAt: string;
  isDemo: boolean;
  suggestion: {
    id: string;
    classification: ReplyClassification;
    status: SuggestionState;
    ambiguous: boolean;
  } | null;
}

/** Status is never colour alone (UI 46): each reading has its own icon and label. */
export const REPLY_STATUS: Readonly<Record<ReplyClassification, StatusDescriptor>> = {
  REPLIED: { label: 'Replied', icon: 'Mail', tone: 'info', hint: 'A person replied.' },
  INTERVIEW: {
    label: 'Interview',
    icon: 'CalendarDays',
    tone: 'success',
    hint: 'It looks like an invitation to talk or to be assessed.',
  },
  REJECTED: {
    label: 'Rejected',
    icon: 'XCircle',
    tone: 'danger',
    hint: 'It says they will not go ahead.',
  },
  OTHER: {
    label: 'Other',
    icon: 'Minus',
    tone: 'neutral',
    hint: 'An automatic reply or something else.',
  },
};

export const NEEDS_DECISION: StatusDescriptor = {
  label: 'Needs your decision',
  icon: 'CircleHelp',
  tone: 'warning',
  hint: 'The signals disagree, so ColdPrep has not chosen for you.',
};
