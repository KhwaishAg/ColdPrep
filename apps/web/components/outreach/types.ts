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
  send: { available: boolean; reason: string };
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
