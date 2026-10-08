import type { DraftContext, DraftIssue, Personalization } from '@coldprep/shared';

export interface DraftVersion {
  id: string;
  version: number;
  isAiGenerated: boolean;
  editedByUserAt: string | null;
  createdAt: string;
}

export interface OutreachDetail {
  id: string;
  status: 'DRAFT' | 'QUEUED' | 'SENT' | 'DELIVERY_FAILED' | 'REPLIED' | 'BOUNCED' | 'STOPPED';
  subject: string | null;
  isDemo: boolean;
  updatedAt: string;
  company: { id: string; name: string; logoUrl: string | null; domain: string | null };
  contact: { id: string; name: string; role: string | null; email: string | null } | null;
  opportunity: { id: string; title: string; type: string; location: string | null } | null;
  draft: {
    id: string;
    version: number;
    subject: string;
    body: string;
    isAiGenerated: boolean;
    promptVersion: string | null;
    modelVersion: string | null;
    groundingRefs: string[];
    editedByUserAt: string | null;
    createdAt: string;
  } | null;
  versions: DraftVersion[];
  contacts: { id: string; name: string; role: string | null; email: string | null }[];
  /** The facts a draft may use. The screen re-checks as the student types. */
  context: DraftContext | null;
  panel: Personalization | null;
  issues: DraftIssue[];
  recipientHasEmail: boolean;
  /** The student asked ColdPrep to stop contacting the recipient (SRS 7). */
  stopped: boolean;
  /** Set when this email is a follow-up: the one it follows. */
  followUpOfId: string | null;
  followUpOf: { id: string; subject: string | null } | null;
  asFollowUp: {
    id: string;
    status: 'SCHEDULED' | 'SENT' | 'CANCELLED' | 'SKIPPED' | 'FAILED';
    sequenceNumber: number;
    scheduledAt: string;
    cancelReason: string | null;
  } | null;
  /** The follow-ups after this email (FR-028). */
  followUps: {
    id: string;
    sequenceNumber: number;
    status: 'SCHEDULED' | 'SENT' | 'CANCELLED' | 'SKIPPED' | 'FAILED';
    scheduledAt: string;
    cancelReason: string | null;
    followUpOutreachId: string | null;
  }[];
  /** What goes with the email: the resume, or files the student added. */
  attachments: {
    id: string;
    kind: 'RESUME' | 'FILE';
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  }[];
  /** Resumes that can be attached with one click, the main one first. */
  resumes: { id: string; label: string; fileName: string; sizeBytes: number; isPrimary: boolean }[];
  /** What the student asked this draft to focus on, in their own words. */
  guidance: string | null;
  sentAt: string | null;
  lastError: string | null;
  /** Whether it could be sent now, and if not, why (FR-026). */
  send: {
    available: boolean;
    reason: string | null;
    account: { email: string; provider: string } | null;
  };
  /** What ColdPrep sent, with the provider's own ids (FR-027). */
  messages: {
    id: string;
    provider: string;
    providerMessageId: string;
    providerThreadId: string;
    fromEmail: string;
    toEmails: string[];
    subject: string | null;
    sentAt: string;
  }[];
  /** Every send attempt and what it came to (FR-029). */
  attempts: { id: string; outcome: 'SENT' | 'FAILED'; at: string; mayHaveSent: boolean }[];
}

export interface OutreachRow {
  id: string;
  status: OutreachDetail['status'];
  subject: string | null;
  updatedAt: string;
  isDemo: boolean;
  company: { id: string; name: string; logoUrl: string | null } | null;
  contact: { id: string; name: string } | null;
  opportunity: { id: string; title: string } | null;
  draft: { version: number; isAiGenerated: boolean; editedByUserAt: string | null } | null;
}
