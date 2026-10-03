import type {
  ApplicationStage,
  AttendanceStatus,
  CampusEventType,
  EligibilityResult,
  EligibilityRuleType,
  OpportunityType,
  StageOutcome,
} from '@coldprep/shared';
import type { ApplicationEventRow } from '@/components/applications/types';

/** One row of the On-Campus drives table (UI §15). Dates arrive as ISO strings. */
export interface DriveListItem {
  id: string;
  isDemo: boolean;
  company: {
    id: string;
    name: string;
    logoUrl: string | null;
    domain: string | null;
    industry: string | null;
  };
  role: string;
  type: OpportunityType;
  driveDate: string | null;
  locationText: string | null;
  compensationText: string | null;
  isRegistered: boolean;
  attendance: AttendanceStatus;
  application: { id: string; stage: ApplicationStage; outcome: string } | null;
  currentStage: string;
  nextEvent: { id: string; type: CampusEventType; title: string; startsAt: string } | null;
  eligibility: EligibilityResult;
}

export interface CampusEventRow {
  id: string;
  type: CampusEventType;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  meetingUrl: string | null;
  instructions: string | null;
  attendance: AttendanceStatus;
}

export interface ProcessStageRow {
  id: string;
  name: string;
  kind: CampusEventType;
  sortOrder: number;
  outcome: StageOutcome;
  resultAt: string | null;
  notes: string | null;
}

export interface RuleRow {
  id: string;
  type: EligibilityRuleType;
  label: string;
  config: Record<string, unknown>;
  sortOrder: number;
}

export interface DriveDetail extends DriveListItem {
  noticeText: string | null;
  noticeUrl: string | null;
  bondText: string | null;
  reference: string | null;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  registeredAt: string | null;
  events: CampusEventRow[];
  stages: ProcessStageRow[];
  rules: RuleRow[];
  history: ApplicationEventRow[];
}

/** FR-014 as the API returns it. */
export interface CampusSummary {
  opportunities: number;
  oasReceived: number;
  oasAttempted: number;
  oasCleared: number;
  interviews: number;
  offers: number;
}
