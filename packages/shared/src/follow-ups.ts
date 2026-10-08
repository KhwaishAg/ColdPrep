import type { DraftContext, TemplateDraft } from './outreach';

/**
 * Follow-ups (FR-028, FR-040, FR-043, SRS 7, SRS 8.1).
 *
 * A follow-up is a reminder with a draft attached, never an email that sends itself. It is
 * scheduled when an email is sent; when it falls due ColdPrep writes a short draft and tells
 * the student, who reads it and confirms it like any other email. What stops it being a
 * runaway is in this file: a hard cap per contact, a stop-contact list, and cancellation the
 * moment anyone replies.
 */

/** The most follow-ups ever sent to one contact, across everything the student has written them. */
export const FOLLOW_UP_CAP = 2;

export const DEFAULT_FOLLOW_UP_DELAY_DAYS = 5;
export const MIN_FOLLOW_UP_DELAY_DAYS = 1;
export const MAX_FOLLOW_UP_DELAY_DAYS = 30;

const DAY_MS = 86_400_000;

/** When a follow-up to an email sent at `sentAt` falls due. */
export function followUpDueAt(sentAt: Date, delayDays: number): Date {
  const days = Math.min(
    MAX_FOLLOW_UP_DELAY_DAYS,
    Math.max(MIN_FOLLOW_UP_DELAY_DAYS, Math.round(delayDays)),
  );
  return new Date(sentAt.getTime() + days * DAY_MS);
}

/** Why a follow-up was cancelled or skipped, as the student reads it. */
export const FOLLOW_UP_REASONS: Readonly<Record<string, string>> = {
  REPLIED: 'They replied.',
  STOPPED: 'You asked ColdPrep to stop contacting them.',
  CAP: `That is the most follow-ups ColdPrep sends one person (${FOLLOW_UP_CAP}).`,
  FINISHED: 'The application is finished.',
  SENT_ANOTHER: 'A follow-up to them was already sent.',
  STUDENT: 'You cancelled it.',
  OFF: 'Follow-ups were switched off.',
  DISCARDED: 'You discarded the draft.',
};

export const reasonText = (code: string | null | undefined): string =>
  (code && FOLLOW_UP_REASONS[code]) || 'It was cancelled.';

/**
 * The short follow-up written from the same closed list of facts as the first email, so it
 * passes the same checks: no figures, no names, no claim of knowing them. It says nothing the
 * first email did not, and it has no date, because a date is a figure the checks would refuse.
 */
export function templateFollowUp(
  ctx: DraftContext,
  options: { sequence: number; originalSubject: string | null },
): TemplateDraft {
  const used: string[] = ['student.name', 'company.name'];
  const first = ctx.contact?.name.split(/\s+/)[0];
  if (ctx.contact) used.push('contact.name');
  const greeting = first ? `Hi ${first},` : `Hello ${ctx.company.name} team,`;

  const about = ctx.role
    ? `the ${ctx.role.title} role at ${ctx.company.name}`
    : `opportunities at ${ctx.company.name}`;
  if (ctx.role) used.push('role.title');

  const lines =
    options.sequence <= 1
      ? [
          `I wanted to follow up on my earlier email about ${about}. I am still very interested, and I would be glad to answer any questions or share more about my work.`,
          'Thank you for your time.',
        ]
      : [
          `I am following up once more on my email about ${about}. I know how busy things get.`,
          'If now is not the right time, I understand, and thank you for considering it.',
        ];

  const sign = ['Best,', ctx.student.name].join('\n');
  const original = options.originalSubject?.trim();
  const subject = original
    ? /^re:/i.test(original)
      ? original
      : `Re: ${original}`
    : `Following up: ${ctx.role?.title ?? ctx.company.name}`;

  return {
    subject: subject.slice(0, 200),
    body: [greeting, ...lines, sign].join('\n\n'),
    usedFacts: used,
  };
}
