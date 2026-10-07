/**
 * Limits on sending, so one slip cannot become a flood of email (SRS 8.1, 8.2).
 *
 * "Accidental mass email" is a named threat. A cold-email tool that can send fifty
 * messages with one stray click is dangerous to the student's own address and
 * reputation, so there is a daily cap and a short-term rate, both enforced where the
 * send is accepted and again where it is made.
 */

/** Emails a student can send in a day. A person writing cold emails by hand does not need more. */
export const DAILY_SEND_CAP = 20;

/** And no more than this many in any minute. */
export const SENDS_PER_MINUTE = 3;

/** A confirmation to send is good for this long, and for exactly the text that was shown. */
export const SEND_CONFIRMATION_TTL_SECONDS = 600;

export interface SendLimitCheck {
  /** Emails already sent, or accepted for sending, in the last 24 hours. */
  sentToday: number;
  /** And in the last minute. */
  sentLastMinute: number;
}

/** A sentence for the student when a send is refused, or null when it may go ahead. */
export function sendLimitReason({ sentToday, sentLastMinute }: SendLimitCheck): string | null {
  if (sentToday >= DAILY_SEND_CAP) {
    return `You have sent ${DAILY_SEND_CAP} emails in the last day, which is the most ColdPrep sends in a day. This protects your address from looking like spam. Try again tomorrow.`;
  }
  if (sentLastMinute >= SENDS_PER_MINUTE) {
    return 'That is a lot of emails very quickly. Wait a minute, then send the next one.';
  }
  return null;
}
