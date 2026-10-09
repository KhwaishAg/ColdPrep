/**
 * Every enumerated value in ColdPrep, declared once.
 *
 * Prisma generates its own enums from the schema; these are the single source
 * the web app, API and worker agree on, and the Prisma schema mirrors them
 * name-for-name so the two never drift.
 */

/** SRS 3.6 — the normalised application pipeline. */
export const APPLICATION_STAGES = [
  'DISCOVERED',
  'SAVED',
  'APPLIED',
  'CONTACTED',
  'ACKNOWLEDGED',
  'OA_PPT',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'OFFER',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];

/** Stages nothing moves out of. */
export const TERMINAL_STAGES = [
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
] as const satisfies readonly ApplicationStage[];

/** Stage order for funnels and progress indicators. Terminal states sit outside it. */
export const STAGE_ORDER: readonly ApplicationStage[] = [
  'DISCOVERED',
  'SAVED',
  'APPLIED',
  'CONTACTED',
  'ACKNOWLEDGED',
  'OA_PPT',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'OFFER',
  'ACCEPTED',
];

/** How the student reached the opportunity. On-campus and off-campus stay visually distinct (SRS 6.1). */
export const APPLICATION_CHANNELS = ['ON_CAMPUS', 'OFF_CAMPUS', 'REFERRAL'] as const;
export type ApplicationChannel = (typeof APPLICATION_CHANNELS)[number];

export const APPLICATION_OUTCOMES = [
  'PENDING',
  'IN_PROGRESS',
  'OFFER',
  'REJECTED',
  'WITHDRAWN',
  'LAPSED',
] as const;
export type ApplicationOutcome = (typeof APPLICATION_OUTCOMES)[number];

/** FR-015 — every stage change, correction and note is one of these. */
export const APPLICATION_EVENT_TYPES = [
  'CREATED',
  'STAGE_CHANGED',
  'STAGE_CORRECTED',
  'OUTREACH_SENT',
  'REPLY_RECEIVED',
  'EVENT_SCHEDULED',
  'ASSESSMENT_RECORDED',
  'OUTCOME_RECORDED',
  'NOTE_ADDED',
  'DOCUMENT_ATTACHED',
] as const;
export type ApplicationEventType = (typeof APPLICATION_EVENT_TYPES)[number];

export const OPPORTUNITY_TYPES = [
  'INTERNSHIP',
  'FULL_TIME',
  'INTERNSHIP_PLUS_PPO',
  'APPRENTICESHIP',
  'CONTRACT',
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const OPPORTUNITY_STATUSES = ['OPEN', 'CLOSED', 'UNKNOWN', 'ARCHIVED'] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export const WORK_MODES = ['ONSITE', 'HYBRID', 'REMOTE', 'UNKNOWN'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

/** FR-021 — where a stored company fact came from. */
export const DATA_SOURCES = [
  'USER_ENTERED',
  'USER_PASTED',
  'COMPANY_WEBSITE',
  'CAREERS_PAGE',
  'JOB_POSTING',
  'PUBLIC_API',
  'CAMPUS_NOTICE',
] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/** FR-021 — confidence is shown next to anything sourced externally. */
export const CONFIDENCE_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CONFIRMED'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

/** FR-012. Event colours are fixed in UI 23: PPT blue, OA purple, Interview orange, Task gray. */
export const CAMPUS_EVENT_TYPES = [
  'PPT',
  'ONLINE_ASSESSMENT',
  'GROUP_DISCUSSION',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'MANAGERIAL_INTERVIEW',
  'RESULT_ANNOUNCEMENT',
  'DOCUMENT_SUBMISSION',
] as const;
export type CampusEventType = (typeof CAMPUS_EVENT_TYPES)[number];

export const CALENDAR_EVENT_CATEGORIES = [
  'PPT',
  'ONLINE_ASSESSMENT',
  'INTERVIEW',
  'OFFER_DEADLINE',
  'TASK',
  'FOLLOW_UP',
  'STUDY_SESSION',
  'OTHER',
] as const;
export type CalendarEventCategory = (typeof CALENDAR_EVENT_CATEGORIES)[number];

export const ATTENDANCE_STATUSES = [
  'NOT_APPLICABLE',
  'REGISTERED',
  'ATTENDED',
  'MISSED',
  'EXCUSED',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** FR-013 — the outcome of one process stage, not of the whole application. */
export const STAGE_OUTCOMES = [
  'PENDING',
  'CLEARED',
  'NOT_CLEARED',
  'WAITLISTED',
  'SKIPPED',
] as const;
export type StageOutcome = (typeof STAGE_OUTCOMES)[number];

/** FR-011 — named so an ineligible verdict can say which rule failed. */
export const ELIGIBILITY_RULE_TYPES = [
  'MIN_CGPA',
  'ALLOWED_BRANCHES',
  'GRADUATION_YEAR',
  'MAX_ACTIVE_BACKLOGS',
  'MAX_TOTAL_BACKLOGS',
  'NO_EXISTING_OFFER',
  'GENDER_SPECIFIC_DRIVE',
  'CUSTOM',
] as const;
export type EligibilityRuleType = (typeof ELIGIBILITY_RULE_TYPES)[number];

export const SKILL_CATEGORIES = [
  'LANGUAGE',
  'FRAMEWORK',
  'DATABASE',
  'TOOL',
  'CLOUD',
  'CONCEPT',
  'DOMAIN',
  'SOFT_SKILL',
] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

/** FR-003 — each level carries evidence links, never a bare self-rating. */
export const PROFICIENCY_LEVELS = ['AWARE', 'FAMILIAR', 'PROFICIENT', 'ADVANCED'] as const;
export type ProficiencyLevel = (typeof PROFICIENCY_LEVELS)[number];

export const TARGET_ROLE_CATEGORIES = [
  'SOFTWARE',
  'AI_ML',
  'DATA',
  'WEB',
  'MOBILE',
  'DEVOPS',
  'PRODUCT',
  'QUANT',
  'CONSULTING',
  'OTHER',
] as const;
export type TargetRoleCategory = (typeof TARGET_ROLE_CATEGORIES)[number];

/** UI 44, step 2. */
export const TARGET_EMPLOYMENT_TYPES = ['INTERNSHIP', 'FULL_TIME', 'BOTH'] as const;
export type TargetEmploymentType = (typeof TARGET_EMPLOYMENT_TYPES)[number];

export const OUTREACH_STATUSES = [
  'DRAFT',
  'QUEUED',
  'SENT',
  'DELIVERY_FAILED',
  'REPLIED',
  'BOUNCED',
  'STOPPED',
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export const EMAIL_DIRECTIONS = ['OUTBOUND', 'INBOUND'] as const;
export type EmailDirection = (typeof EMAIL_DIRECTIONS)[number];

/** FR-033 — classifications are suggestions until confirmed (NFR-016). */
export const REPLY_CLASSIFICATIONS = ['REPLIED', 'INTERVIEW', 'REJECTED', 'OTHER'] as const;
export type ReplyClassification = (typeof REPLY_CLASSIFICATIONS)[number];

export const SUGGESTION_STATUSES = ['PENDING', 'CONFIRMED', 'IGNORED', 'SUPERSEDED'] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export const FOLLOW_UP_STATUSES = ['SCHEDULED', 'SENT', 'CANCELLED', 'SKIPPED', 'FAILED'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const INTEGRATION_PROVIDERS = ['GOOGLE', 'MICROSOFT'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

/** SRS 6.2 — minimum practical scopes, recorded per connection. */
export const INTEGRATION_CAPABILITIES = ['MAIL_SEND', 'MAIL_READ', 'CALENDAR'] as const;
export type IntegrationCapability = (typeof INTEGRATION_CAPABILITIES)[number];

export const CONNECTION_STATUSES = [
  'CONNECTED',
  'EXPIRED',
  'REVOKED',
  'DISCONNECTED',
  'ERROR',
] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** FR-050 — default board columns; the user can reconfigure them. */
export const DEFAULT_BOARD_COLUMNS = [
  'Backlog',
  'This Week',
  'Today',
  'In Progress',
  'Done',
] as const;

export const TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** UI 24 groups the Today page by these. */
export const TASK_PRIORITIES = ['MUST_DO', 'SHOULD_DO', 'IF_TIME'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_CATEGORIES = [
  'PREPARATION',
  'APPLICATION',
  'OUTREACH',
  'FOLLOW_UP',
  'ADMIN',
  'INTERVIEW',
  'OTHER',
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

/** FR-061. */
export const TOPIC_CATEGORIES = [
  'DSA',
  'SQL',
  'OOP',
  'OPERATING_SYSTEMS',
  'DBMS',
  'COMPUTER_NETWORKS',
  'SYSTEM_DESIGN',
  'APTITUDE',
  'PROJECTS',
  'BEHAVIOURAL',
  'DOMAIN_SPECIFIC',
] as const;
export type TopicCategory = (typeof TOPIC_CATEGORIES)[number];

export const PREPARATION_PLAN_STATUSES = ['ACTIVE', 'COMPLETED', 'PAUSED', 'ARCHIVED'] as const;
export type PreparationPlanStatus = (typeof PREPARATION_PLAN_STATUSES)[number];

export const ASSESSMENT_TYPES = [
  'ONLINE_ASSESSMENT',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'MANAGERIAL_INTERVIEW',
  'GROUP_DISCUSSION',
  'TAKE_HOME',
] as const;
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];

/** FR-062 — self-reported confidence on a recorded round. */
export const CONFIDENCE_RATINGS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type ConfidenceRating = (typeof CONFIDENCE_RATINGS)[number];

export const WEAKNESS_SEVERITIES = ['MINOR', 'MODERATE', 'CRITICAL'] as const;
export type WeaknessSeverity = (typeof WEAKNESS_SEVERITIES)[number];

/** SRS 6.4 — every LLM call is one of these, versioned for reproducibility (11). */
export const AI_JOB_KINDS = [
  'RESUME_EXTRACTION',
  'COMPANY_SUMMARY',
  'REQUIREMENT_EXTRACTION',
  'FIT_ASSESSMENT',
  'EMAIL_DRAFT',
  'REPLY_CLASSIFICATION',
  'PREPARATION_SUGGESTION',
  'ANALYTICS_OBSERVATION',
] as const;
export type AIJobKind = (typeof AI_JOB_KINDS)[number];

export const JOB_STATUSES = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** SRS 8.2 — sensitive actions that always leave a trail. */
export const AUDIT_ACTIONS = [
  'AUTH_SIGN_IN',
  'AUTH_SIGN_OUT',
  'AUTH_PASSWORD_RESET',
  'AUTH_MFA_CHANGED',
  'EMAIL_SENT',
  'EMAIL_SEND_FAILED',
  'INTEGRATION_CONNECTED',
  'INTEGRATION_DISCONNECTED',
  'APPLICATION_STAGE_CHANGED',
  'RESOURCE_DELETED',
  'DATA_EXPORTED',
  'ACCOUNT_DELETION_REQUESTED',
  'STOP_CONTACT_SET',
  'REPLY_SUGGESTION_RESOLVED',
  'EMAIL_DATA_DELETED',
  'STOP_CONTACT_CLEARED',
  'AUTH_SIGN_IN_FAILED',
  'AUTH_SIGN_IN_PAUSED',
  'AUTH_PASSWORD_CHANGED',
  'SESSIONS_REVOKED',
  'DATA_EXPORT_REQUESTED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const REMINDER_CHANNELS = ['IN_APP', 'EMAIL'] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];

export const REMINDER_STATUSES = ['SCHEDULED', 'SENT', 'DISMISSED', 'CANCELLED'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const FUNNEL_EVENT_TYPES = [
  'APPLICATION_CREATED',
  'OUTREACH_SENT',
  'RESPONSE_RECEIVED',
  'INTERVIEW_REACHED',
  'OFFER_RECEIVED',
  'REJECTED',
] as const;
export type FunnelEventType = (typeof FUNNEL_EVENT_TYPES)[number];

/** FR-073 — analytics must show which numbers were entered and which were estimated. */
export const VALUE_PROVENANCE = ['USER_ENTERED', 'DERIVED', 'AI_ESTIMATED'] as const;
export type ValueProvenance = (typeof VALUE_PROVENANCE)[number];

/** Whether a local event is mirrored to a provider calendar (SRS 6.3). */
export const CALENDAR_SYNC_STATUSES = ['LOCAL_ONLY', 'PENDING', 'SYNCED', 'FAILED'] as const;
export type CalendarSyncStatus = (typeof CALENDAR_SYNC_STATUSES)[number];
