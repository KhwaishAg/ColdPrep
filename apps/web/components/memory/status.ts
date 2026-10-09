import type { ConfidenceRating, StageOutcome, StatusDescriptor } from '@coldprep/shared';

/** UI 46: the outcome of a round is a label and an icon as well as a colour. */
export const ROUND_OUTCOME_STATUS: Readonly<Record<StageOutcome, StatusDescriptor>> = {
  PENDING: { label: 'Waiting to hear', icon: 'Clock', tone: 'neutral' },
  CLEARED: { label: 'Cleared', icon: 'CheckCircle2', tone: 'success' },
  NOT_CLEARED: { label: 'Not cleared', icon: 'XCircle', tone: 'danger' },
  WAITLISTED: { label: 'Waitlisted', icon: 'Hourglass', tone: 'warning' },
  SKIPPED: { label: 'Skipped', icon: 'SkipForward', tone: 'neutral' },
};

export const CONFIDENCE_STATUS: Readonly<Record<ConfidenceRating, StatusDescriptor>> = {
  LOW: { label: 'Not confident', icon: 'Minus', tone: 'warning' },
  MEDIUM: { label: 'Fairly confident', icon: 'CircleDot', tone: 'info' },
  HIGH: { label: 'Confident', icon: 'CircleCheck', tone: 'success' },
};
