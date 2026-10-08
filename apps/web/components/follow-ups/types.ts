export type FollowUpState = 'SCHEDULED' | 'SENT' | 'CANCELLED' | 'SKIPPED' | 'FAILED';

/** One follow-up, as the Follow-ups tab lists it (FR-028, FR-043). */
export interface FollowUpRow {
  id: string;
  status: FollowUpState;
  sequenceNumber: number;
  scheduledAt: string;
  overdue: boolean;
  /** Why it was cancelled, in a sentence. */
  reason: string | null;
  sentAt: string | null;
  /** The email written for it, once it is due or has been asked for. */
  draftOutreachId: string | null;
  company: { id: string; name: string } | null;
  contact: { id: string; name: string } | null;
  role: string | null;
  original: { id: string; subject: string | null; sentAt: string | null };
  applicationId: string | null;
}

export interface FollowUpList {
  waiting: FollowUpRow[];
  overdue: number;
  recent: FollowUpRow[];
  /** The most follow-ups ColdPrep sends one person. */
  cap: number;
}

export interface StopRow {
  id: string;
  email: string;
  reason: string | null;
  createdAt: string;
  contact: { id: string; name: string; company: { name: string } } | null;
}

export interface FollowUpSettings {
  enabled: boolean;
  delayDays: number;
  cap: number;
}

/** A follow-up as the composer knows it, from the email it follows or from itself. */
export interface FollowUpLink {
  id: string;
  sequenceNumber: number;
  status: FollowUpState;
  scheduledAt: string;
  cancelReason: string | null;
  followUpOutreachId?: string | null;
}
