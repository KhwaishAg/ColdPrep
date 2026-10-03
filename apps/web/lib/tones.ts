import type { Tone } from '@coldprep/shared';

/**
 * Tone to Tailwind classes.
 *
 * The shared package gives every status a tone; this is the only place a tone
 * becomes colour. A component asks for `toneClasses('interview')` and gets the
 * right pair in both themes, so no component holds a colour of its own.
 */

interface ToneClasses {
  /** Foreground only, for an icon or inline text. */
  readonly text: string;
  /** Tinted surface plus foreground, for a badge or chip. */
  readonly chip: string;
  /** For a progress bar or a left accent rule. */
  readonly fill: string;
  /** A 2px marker, used on timeline nodes and calendar entries. */
  readonly border: string;
}

const TONES: Record<Tone, ToneClasses> = {
  neutral: {
    text: 'text-tone-neutral',
    chip: 'bg-tone-neutral-surface text-tone-neutral',
    fill: 'bg-tone-neutral',
    border: 'border-tone-neutral',
  },
  info: {
    text: 'text-tone-info',
    chip: 'bg-tone-info-surface text-tone-info',
    fill: 'bg-tone-info',
    border: 'border-tone-info',
  },
  progress: {
    text: 'text-tone-progress',
    chip: 'bg-tone-progress-surface text-tone-progress',
    fill: 'bg-tone-progress',
    border: 'border-tone-progress',
  },
  success: {
    text: 'text-tone-success',
    chip: 'bg-tone-success-surface text-tone-success',
    fill: 'bg-tone-success',
    border: 'border-tone-success',
  },
  warning: {
    text: 'text-tone-warning',
    chip: 'bg-tone-warning-surface text-tone-warning',
    fill: 'bg-tone-warning',
    border: 'border-tone-warning',
  },
  danger: {
    text: 'text-tone-danger',
    chip: 'bg-tone-danger-surface text-tone-danger',
    fill: 'bg-tone-danger',
    border: 'border-tone-danger',
  },
  ai: {
    text: 'text-tone-ai',
    chip: 'bg-tone-ai-surface text-tone-ai',
    fill: 'bg-tone-ai',
    border: 'border-tone-ai',
  },
  ppt: {
    text: 'text-tone-ppt',
    chip: 'bg-tone-ppt-surface text-tone-ppt',
    fill: 'bg-tone-ppt',
    border: 'border-tone-ppt',
  },
  assessment: {
    text: 'text-tone-assessment',
    chip: 'bg-tone-assessment-surface text-tone-assessment',
    fill: 'bg-tone-assessment',
    border: 'border-tone-assessment',
  },
  interview: {
    text: 'text-tone-interview',
    chip: 'bg-tone-interview-surface text-tone-interview',
    fill: 'bg-tone-interview',
    border: 'border-tone-interview',
  },
  offer: {
    text: 'text-tone-offer',
    chip: 'bg-tone-offer-surface text-tone-offer',
    fill: 'bg-tone-offer',
    border: 'border-tone-offer',
  },
  task: {
    text: 'text-tone-task',
    chip: 'bg-tone-task-surface text-tone-task',
    fill: 'bg-tone-task',
    border: 'border-tone-task',
  },
};

export function toneClasses(tone: Tone): ToneClasses {
  return TONES[tone];
}
