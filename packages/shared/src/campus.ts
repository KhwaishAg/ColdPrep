import type {
  ApplicationStage,
  AttendanceStatus,
  CalendarEventCategory,
  CampusEventType,
  StageOutcome,
} from './enums';

/**
 * Campus process rules and the FR-014 counts. Pure, shared by API and web.
 */

/** The application stage a campus event type corresponds to, or null when it implies none. */
export function applicationStageFor(type: CampusEventType): ApplicationStage | null {
  switch (type) {
    case 'PPT':
    case 'ONLINE_ASSESSMENT':
    case 'GROUP_DISCUSSION':
      return 'OA_PPT';
    case 'TECHNICAL_INTERVIEW':
    case 'MANAGERIAL_INTERVIEW':
      return 'TECHNICAL_INTERVIEW';
    case 'HR_INTERVIEW':
      return 'HR_INTERVIEW';
    case 'RESULT_ANNOUNCEMENT':
    case 'DOCUMENT_SUBMISSION':
      return null;
  }
}

/** Event colours are fixed in UI §23: PPT blue, OA purple, interviews orange. */
export function calendarCategoryFor(type: CampusEventType): CalendarEventCategory {
  switch (type) {
    case 'PPT':
      return 'PPT';
    case 'ONLINE_ASSESSMENT':
      return 'ONLINE_ASSESSMENT';
    case 'GROUP_DISCUSSION':
    case 'TECHNICAL_INTERVIEW':
    case 'HR_INTERVIEW':
    case 'MANAGERIAL_INTERVIEW':
      return 'INTERVIEW';
    case 'RESULT_ANNOUNCEMENT':
    case 'DOCUMENT_SUBMISSION':
      return 'OTHER';
  }
}

export const INTERVIEW_TYPES: readonly CampusEventType[] = [
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'MANAGERIAL_INTERVIEW',
];

export function isInterviewType(type: CampusEventType): boolean {
  return INTERVIEW_TYPES.includes(type);
}

/** The stages every drive starts with (UI §16: PPT, OA, Technical, HR). */
export const DEFAULT_PROCESS_STAGES: readonly { name: string; kind: CampusEventType }[] = [
  { name: 'PPT', kind: 'PPT' },
  { name: 'Online assessment', kind: 'ONLINE_ASSESSMENT' },
  { name: 'Technical interview', kind: 'TECHNICAL_INTERVIEW' },
  { name: 'HR interview', kind: 'HR_INTERVIEW' },
];

/** An outcome that means the student actually took part and got a decision. */
const DECIDED: readonly StageOutcome[] = ['CLEARED', 'NOT_CLEARED', 'WAITLISTED'];

export interface DriveFacts {
  readonly stages: readonly { kind: CampusEventType; outcome: StageOutcome }[];
  readonly events: readonly { type: CampusEventType; attendance: AttendanceStatus }[];
  /** From the application's events still in force (never the cached stage). */
  readonly reachedInterview: boolean;
  readonly reachedOffer: boolean;
}

export interface CampusCounts {
  /** Drives the student is tracking. */
  readonly opportunities: number;
  readonly oasReceived: number;
  readonly oasAttempted: number;
  readonly oasCleared: number;
  readonly interviews: number;
  readonly offers: number;
}

/**
 * FR-014. The definitions, stated once:
 *
 *   OA received   an OA is scheduled, or its stage has been decided
 *   OA attempted  the OA was attended, or its stage has a decision
 *   OA cleared    the OA stage is marked cleared
 *   Interviews    drives where an interview is scheduled or decided, or the
 *                 application reached an interview stage
 *   Offers        drives where the application reached the offer stage and the
 *                 offer is still in force (a corrected-away offer does not count)
 *
 * Counts are per drive, not per round: two technical rounds at one company is
 * one interview in the tally.
 */
export function countCampus(drives: readonly DriveFacts[]): CampusCounts {
  let oasReceived = 0;
  let oasAttempted = 0;
  let oasCleared = 0;
  let interviews = 0;
  let offers = 0;

  for (const drive of drives) {
    const oaStages = drive.stages.filter((s) => s.kind === 'ONLINE_ASSESSMENT');
    const oaEvents = drive.events.filter((e) => e.type === 'ONLINE_ASSESSMENT');

    const decided = oaStages.some((s) => DECIDED.includes(s.outcome));
    if (oaEvents.length > 0 || decided) oasReceived += 1;
    if (decided || oaEvents.some((e) => e.attendance === 'ATTENDED')) oasAttempted += 1;
    if (oaStages.some((s) => s.outcome === 'CLEARED')) oasCleared += 1;

    const interviewScheduledOrDecided =
      drive.events.some((e) => isInterviewType(e.type)) ||
      drive.stages.some((s) => isInterviewType(s.kind) && DECIDED.includes(s.outcome));
    if (interviewScheduledOrDecided || drive.reachedInterview) interviews += 1;

    if (drive.reachedOffer) offers += 1;
  }

  return {
    opportunities: drives.length,
    oasReceived,
    oasAttempted,
    oasCleared,
    interviews,
    offers,
  };
}

/**
 * The name shown as the drive's current stage in the table: the first stage
 * still awaiting a result, else the last one. Offer states win.
 */
export function currentStageName(
  stages: readonly { name: string; outcome: StageOutcome; sortOrder: number }[],
  applicationStage: ApplicationStage,
): string {
  if (applicationStage === 'OFFER' || applicationStage === 'ACCEPTED') return 'Offer';
  const ordered = [...stages].sort((a, b) => a.sortOrder - b.sortOrder);
  const next = ordered.find((s) => s.outcome === 'PENDING');
  if (next) return next.name;
  return ordered.at(-1)?.name ?? 'Not started';
}
