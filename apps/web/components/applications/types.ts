import type { FitSummaryRow } from '@/components/fit/fit-badge';
import type { ApplicationChannel, ApplicationEventType, ApplicationStage } from '@coldprep/shared';

export interface CompanyRef {
  id: string;
  name: string;
  logoUrl: string | null;
  domain: string | null;
}

export interface ApplicationRow {
  id: string;
  channel: ApplicationChannel;
  stage: ApplicationStage;
  outcome: string;
  lastActivityAt: string;
  appliedAt: string | null;
  isArchived: boolean;
  opportunity: {
    id: string;
    title: string;
    type: string;
    location: string | null;
    company: CompanyRef;
    /** The latest fit, newest first, at most one. */
    fitAssessments?: FitSummaryRow[];
  };
}

export interface ApplicationEventRow {
  id: string;
  type: ApplicationEventType;
  fromStage: ApplicationStage | null;
  toStage: ApplicationStage | null;
  summary: string;
  occurredAt: string;
  createdAt: string;
  correctsEventId: string | null;
}

export interface ApplicationDetail extends ApplicationRow {
  notes: string | null;
  events: ApplicationEventRow[];
  applicationNotes: { id: string; body: string; createdAt: string }[];
}

export interface OpportunityRow {
  id: string;
  title: string;
  type: string;
  company: { id: string; name: string; logoUrl: string | null };
  applications: { id: string; stage: ApplicationStage }[];
}

export interface CompanyListRow {
  id: string;
  name: string;
  domain: string | null;
  logoUrl: string | null;
  industry: string | null;
  headquarters: string | null;
  isDemo: boolean;
  _count: { opportunities: number; contacts: number };
}
