import type {
  ApplicationChannel,
  ApplicationStage,
  AttendanceStatus,
  CalendarEventCategory,
  CalendarSyncStatus,
  ConnectionStatus,
  IntegrationProvider,
  CampusEventType,
  ConfidenceLevel,
  ProficiencyLevel,
  StageOutcome,
  TargetRoleCategory,
  TaskCategory,
  TaskPriority,
  TopicCategory,
} from './enums';

/**
 * Display metadata for every status the UI renders.
 *
 * UI 46 is strict about this: status is never communicated by colour alone, so
 * each descriptor carries a human label, a Lucide icon name and a tone. The
 * three travel together and the UI is not allowed to use one without the
 * others. Keeping them here rather than in the web app means the API, emails
 * and exports describe a stage the same way the screen does.
 */
export interface StatusDescriptor {
  /** Sentence-case, human. UI 40 forbids shouty or marketing copy. */
  readonly label: string;
  /** Lucide icon name. UI 32: Lucide only, never an emoji. */
  readonly icon: string;
  readonly tone: Tone;
  /** Short explanation for tooltips and screen readers. */
  readonly hint?: string;
}

/**
 * The semantic palette. Tones map to CSS variables in the web app, so adding a
 * tone here means adding one token pair there — not a new hard-coded colour.
 */
export type Tone =
  | 'neutral' // not started, informational
  | 'info' // in motion, awaiting someone else
  | 'progress' // actively being worked
  | 'success'
  | 'warning'
  | 'danger'
  | 'ai' // AI-generated or AI-suggested (UI 39)
  | 'ppt' // UI 23 event colours, fixed by spec
  | 'assessment'
  | 'interview'
  | 'offer'
  | 'task';

export const STAGE_LABELS: Readonly<Record<ApplicationStage, StatusDescriptor>> = {
  DISCOVERED: {
    label: 'Discovered',
    icon: 'Telescope',
    tone: 'neutral',
    hint: 'Found, not yet acted on.',
  },
  SAVED: { label: 'Saved', icon: 'Bookmark', tone: 'neutral', hint: 'Shortlisted for later.' },
  APPLIED: { label: 'Applied', icon: 'Send', tone: 'info', hint: 'Application submitted.' },
  CONTACTED: {
    label: 'Contacted',
    icon: 'Mail',
    tone: 'info',
    hint: 'Outreach sent, no reply yet.',
  },
  ACKNOWLEDGED: {
    label: 'Acknowledged',
    icon: 'MailCheck',
    tone: 'info',
    hint: 'They replied and the conversation is open.',
  },
  OA_PPT: {
    label: 'OA / PPT',
    icon: 'ClipboardList',
    tone: 'assessment',
    hint: 'Assessment or pre-placement talk stage.',
  },
  TECHNICAL_INTERVIEW: { label: 'Technical interview', icon: 'Code', tone: 'interview' },
  HR_INTERVIEW: { label: 'HR interview', icon: 'Users', tone: 'interview' },
  OFFER: { label: 'Offer', icon: 'Award', tone: 'offer', hint: 'Offer received, not yet decided.' },
  ACCEPTED: { label: 'Accepted', icon: 'CheckCircle2', tone: 'success' },
  REJECTED: { label: 'Rejected', icon: 'XCircle', tone: 'danger' },
  WITHDRAWN: {
    label: 'Withdrawn',
    icon: 'MinusCircle',
    tone: 'neutral',
    hint: 'You stepped away from this one.',
  },
};

export const CHANNEL_LABELS: Readonly<Record<ApplicationChannel, StatusDescriptor>> = {
  ON_CAMPUS: { label: 'On-campus', icon: 'School', tone: 'info' },
  OFF_CAMPUS: { label: 'Off-campus', icon: 'Globe', tone: 'ai' },
  REFERRAL: { label: 'Referral', icon: 'UserPlus', tone: 'progress' },
};

/** UI 23 fixes these colours: PPT blue, OA purple, Interview orange, Task gray. */
export const CALENDAR_CATEGORY_LABELS: Readonly<Record<CalendarEventCategory, StatusDescriptor>> = {
  PPT: { label: 'Pre-placement talk', icon: 'Presentation', tone: 'ppt' },
  ONLINE_ASSESSMENT: { label: 'Online assessment', icon: 'ClipboardList', tone: 'assessment' },
  INTERVIEW: { label: 'Interview', icon: 'CalendarClock', tone: 'interview' },
  OFFER_DEADLINE: { label: 'Offer deadline', icon: 'AlarmClock', tone: 'warning' },
  TASK: { label: 'Task', icon: 'CheckSquare', tone: 'task' },
  FOLLOW_UP: { label: 'Follow-up', icon: 'CornerUpRight', tone: 'info' },
  STUDY_SESSION: { label: 'Study session', icon: 'BookOpen', tone: 'progress' },
  OTHER: { label: 'Other', icon: 'Calendar', tone: 'neutral' },
};

export const CAMPUS_EVENT_LABELS: Readonly<Record<CampusEventType, StatusDescriptor>> = {
  PPT: { label: 'Pre-placement talk', icon: 'Presentation', tone: 'ppt' },
  ONLINE_ASSESSMENT: { label: 'Online assessment', icon: 'ClipboardList', tone: 'assessment' },
  GROUP_DISCUSSION: { label: 'Group discussion', icon: 'MessagesSquare', tone: 'interview' },
  TECHNICAL_INTERVIEW: { label: 'Technical interview', icon: 'Code', tone: 'interview' },
  HR_INTERVIEW: { label: 'HR interview', icon: 'Users', tone: 'interview' },
  MANAGERIAL_INTERVIEW: { label: 'Managerial interview', icon: 'Briefcase', tone: 'interview' },
  RESULT_ANNOUNCEMENT: { label: 'Result', icon: 'Megaphone', tone: 'info' },
  DOCUMENT_SUBMISSION: { label: 'Documents due', icon: 'FileText', tone: 'warning' },
};

export const STAGE_OUTCOME_LABELS: Readonly<Record<StageOutcome, StatusDescriptor>> = {
  PENDING: { label: 'Awaiting result', icon: 'Clock', tone: 'neutral' },
  CLEARED: { label: 'Cleared', icon: 'CheckCircle2', tone: 'success' },
  NOT_CLEARED: { label: 'Not cleared', icon: 'XCircle', tone: 'danger' },
  WAITLISTED: { label: 'Waitlisted', icon: 'Hourglass', tone: 'warning' },
  SKIPPED: { label: 'Skipped', icon: 'SkipForward', tone: 'neutral' },
};

/** UI 24 groups the Today page under these three headings, in this order. */
export const TASK_PRIORITY_LABELS: Readonly<Record<TaskPriority, StatusDescriptor>> = {
  MUST_DO: { label: 'Must do', icon: 'Flame', tone: 'danger' },
  SHOULD_DO: { label: 'Should do', icon: 'ArrowUpRight', tone: 'warning' },
  IF_TIME: { label: 'If I have time', icon: 'Coffee', tone: 'neutral' },
};

export const PROFICIENCY_LABELS: Readonly<Record<ProficiencyLevel, StatusDescriptor>> = {
  AWARE: { label: 'Aware', icon: 'Circle', tone: 'neutral', hint: 'Read about it, not used it.' },
  FAMILIAR: {
    label: 'Familiar',
    icon: 'CircleDot',
    tone: 'info',
    hint: 'Used it in a small project.',
  },
  PROFICIENT: {
    label: 'Proficient',
    icon: 'CircleDashed',
    tone: 'progress',
    hint: 'Shipped something real with it.',
  },
  ADVANCED: {
    label: 'Advanced',
    icon: 'CircleCheck',
    tone: 'success',
    hint: 'Could defend design decisions in an interview.',
  },
};

/** FR-021 — confidence always travels with externally sourced facts. */
export const CONFIDENCE_LABELS: Readonly<Record<ConfidenceLevel, StatusDescriptor>> = {
  LOW: {
    label: 'Low confidence',
    icon: 'HelpCircle',
    tone: 'warning',
    hint: 'Worth checking yourself.',
  },
  MEDIUM: { label: 'Medium confidence', icon: 'Info', tone: 'info' },
  HIGH: { label: 'High confidence', icon: 'ShieldCheck', tone: 'progress' },
  CONFIRMED: {
    label: 'Confirmed by you',
    icon: 'BadgeCheck',
    tone: 'success',
    hint: 'You verified this.',
  },
};

export const TOPIC_LABELS: Readonly<Record<TopicCategory, string>> = {
  DSA: 'Data structures & algorithms',
  SQL: 'SQL',
  OOP: 'Object-oriented programming',
  OPERATING_SYSTEMS: 'Operating systems',
  DBMS: 'DBMS',
  COMPUTER_NETWORKS: 'Computer networks',
  SYSTEM_DESIGN: 'System design',
  APTITUDE: 'Aptitude',
  PROJECTS: 'Your projects',
  BEHAVIOURAL: 'Behavioural',
  DOMAIN_SPECIFIC: 'Domain-specific',
};

/** Turns any SCREAMING_SNAKE enum value into something readable, as a last resort. */
export function humanise(value: string): string {
  const lower = value.toLowerCase().replace(/_/g, ' ');
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** `humanise` turns AI_ML into "Ai ml"; these are the names a student would write. */
export const TARGET_ROLE_LABELS: Readonly<Record<TargetRoleCategory, string>> = {
  SOFTWARE: 'Software',
  AI_ML: 'AI / ML',
  DATA: 'Data',
  WEB: 'Web',
  MOBILE: 'Mobile',
  DEVOPS: 'DevOps',
  PRODUCT: 'Product',
  QUANT: 'Quant',
  CONSULTING: 'Consulting',
  OTHER: 'Other',
};

export const ATTENDANCE_LABELS: Readonly<Record<AttendanceStatus, StatusDescriptor>> = {
  NOT_APPLICABLE: { label: 'Not applicable', icon: 'Minus', tone: 'neutral' },
  REGISTERED: { label: 'Registered', icon: 'ClipboardCheck', tone: 'info' },
  ATTENDED: { label: 'Attended', icon: 'CheckCircle2', tone: 'success' },
  MISSED: { label: 'Missed', icon: 'XCircle', tone: 'danger' },
  EXCUSED: { label: 'Excused', icon: 'MinusCircle', tone: 'neutral' },
};

/** FR-011. How an eligibility verdict is shown: icon and words, never colour alone (UI 46). */
export const ELIGIBILITY_VERDICT_LABELS: Readonly<
  Record<'ELIGIBLE' | 'NOT_ELIGIBLE' | 'NEEDS_CHECK' | 'NO_RULES', StatusDescriptor>
> = {
  ELIGIBLE: { label: 'Eligible', icon: 'CheckCircle2', tone: 'success' },
  NOT_ELIGIBLE: { label: 'Not eligible', icon: 'XCircle', tone: 'danger' },
  NEEDS_CHECK: { label: 'Needs your check', icon: 'HelpCircle', tone: 'warning' },
  NO_RULES: { label: 'No rules set', icon: 'Minus', tone: 'neutral' },
};

/** Where an event stands with the connected calendar. Always a label and an icon, never colour alone (UI 46). */
export const SYNC_STATUS_LABELS: Readonly<Record<CalendarSyncStatus, StatusDescriptor>> = {
  LOCAL_ONLY: { label: 'Only in ColdPrep', icon: 'Calendar', tone: 'neutral' },
  PENDING: { label: 'Adding to calendar', icon: 'Clock', tone: 'info' },
  SYNCED: { label: 'On your calendar', icon: 'CheckCircle2', tone: 'success' },
  FAILED: { label: 'Calendar sync failed', icon: 'XCircle', tone: 'danger' },
};

export const CONNECTION_STATUS_LABELS: Readonly<Record<ConnectionStatus, StatusDescriptor>> = {
  CONNECTED: { label: 'Connected', icon: 'CheckCircle2', tone: 'success' },
  EXPIRED: { label: 'Needs reconnecting', icon: 'AlarmClock', tone: 'warning' },
  REVOKED: { label: 'Access removed', icon: 'XCircle', tone: 'danger' },
  DISCONNECTED: { label: 'Not connected', icon: 'Minus', tone: 'neutral' },
  ERROR: { label: 'Problem connecting', icon: 'XCircle', tone: 'danger' },
};

export const PROVIDER_LABELS: Readonly<
  Record<IntegrationProvider, { name: string; calendar: string }>
> = {
  GOOGLE: { name: 'Google', calendar: 'Google Calendar' },
  MICROSOFT: { name: 'Microsoft', calendar: 'Outlook Calendar' },
};

export const TASK_CATEGORY_LABELS: Readonly<Record<TaskCategory, StatusDescriptor>> = {
  PREPARATION: { label: 'Preparation', icon: 'BookOpen', tone: 'progress' },
  APPLICATION: { label: 'Application', icon: 'Briefcase', tone: 'info' },
  OUTREACH: { label: 'Outreach', icon: 'Send', tone: 'info' },
  FOLLOW_UP: { label: 'Follow-up', icon: 'CornerUpRight', tone: 'info' },
  ADMIN: { label: 'Admin', icon: 'FileText', tone: 'neutral' },
  INTERVIEW: { label: 'Interview', icon: 'CalendarClock', tone: 'interview' },
  OTHER: { label: 'Other', icon: 'CheckSquare', tone: 'task' },
};
