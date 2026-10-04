import type { ApplicationChannel, FunnelRow } from '@coldprep/shared';

export interface Rate {
  numerator: number;
  denominator: number;
  value: number | null;
}

export interface Metrics {
  applied: number;
  responded: number;
  interviews: number;
  offers: number;
  responseRate: Rate;
  interviewRate: Rate;
  offerRate: Rate;
  applicationToResponse: Rate;
  responseToInterview: Rate;
  interviewToOffer: Rate;
}

export interface BreakdownRow {
  key: string;
  label: string;
  applied: number;
  responded: number;
  response: Rate;
}

export interface OverviewData {
  period: {
    key: string;
    label: string;
    from: string;
    to: string;
    previous: { from: string; to: string } | null;
  };
  filters: { channel: ApplicationChannel | 'ALL'; companyId?: string; role?: string };
  companies: { id: string; name: string }[];
  metrics: Metrics;
  previous: Metrics | null;
  funnel: FunnelRow[];
  activity: {
    bucket: 'day' | 'week';
    points: { start: string; applied: number; responses: number; interviews: number }[];
  };
  byCompany: BreakdownRow[];
  byType: BreakdownRow[];
  channels: { channel: ApplicationChannel; metrics: Metrics }[];
  oa: {
    opportunities: number;
    oasReceived: number;
    oasAttempted: number;
    oasCleared: number;
    interviews: number;
    offers: number;
    participation: Rate;
    clearance: Rate;
  };
  preparation: { start: string; hours: number; tasksDone: number }[];
  insights: { id: string; text: string; evidence: string }[];
  provenance: 'DERIVED' | 'AI_ESTIMATED' | 'USER_ENTERED';
}

export const percent = (r: Rate): string =>
  r.value === null ? '—' : `${Math.round(r.value * 100)}`;

/** Points up or down against the period before, or null when there is nothing to compare. */
export function deltaPoints(now: Rate, before: Rate | null | undefined): number | null {
  if (!before || now.value === null || before.value === null) return null;
  return Math.round(now.value * 100) - Math.round(before.value * 100);
}
