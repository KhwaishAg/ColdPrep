/**
 * The weekly review: the last seven days against the seven before, in plain numbers, and at most
 * three things to do next. Every number is counted from the student's own records, every
 * observation says only what was counted, and every action names what it is about. There is no
 * model in it and nothing in it is a prediction (SRS 11: never invent).
 */
export interface WeekCounts {
  applicationsAdded: number;
  /** Moves into an interview round (technical or HR). */
  interviewsReached: number;
  /** Moves into an offer or an accepted offer. */
  offers: number;
  rejections: number;
  emailsSent: number;
  repliesReceived: number;
  tasksDone: number;
  studyMinutes: number;
}

export interface ReviewInputs {
  thisWeek: WeekCounts;
  lastWeek: WeekCounts;
  /** Open tasks past their due date, now. */
  overdueTasks: { id: string; title: string; dueAt: string }[];
  /** Follow-ups scheduled within the next seven days. */
  followUpsDue: { id: string; company: string; scheduledAt: string }[];
  /** Calendar events in the next seven days that call for preparation. */
  upcomingEvents: { id: string; title: string; startsAt: string; category: string }[];
  /** Applied and waiting with no event for at least `STALLED_AFTER_DAYS`. */
  stalled: { id: string; company: string; role: string; daysQuiet: number }[];
  /** Applications that are not archived and not finished. */
  openApplications: number;
}

export const STALLED_AFTER_DAYS = 14;

export interface ReviewMetric {
  key: keyof WeekCounts;
  label: string;
  value: number;
  previous: number;
  /** "up 3", "down 2", "same as last week": words, because colour is never the only signal. */
  change: string;
  unit?: 'minutes';
}

export interface ReviewAction {
  id: string;
  title: string;
  detail: string;
  href: string;
}

export interface WeeklyReview {
  metrics: ReviewMetric[];
  observations: string[];
  nextWeek: ReviewAction[];
  /** True when the week had no activity at all, so the page can say so plainly. */
  quiet: boolean;
}

const LABELS: Record<keyof WeekCounts, string> = {
  applicationsAdded: 'Applications added',
  interviewsReached: 'Interviews reached',
  offers: 'Offers',
  rejections: 'Rejections',
  emailsSent: 'Emails sent',
  repliesReceived: 'Replies received',
  tasksDone: 'Tasks done',
  studyMinutes: 'Study time',
};

const ORDER: (keyof WeekCounts)[] = [
  'applicationsAdded',
  'emailsSent',
  'repliesReceived',
  'interviewsReached',
  'offers',
  'rejections',
  'tasksDone',
  'studyMinutes',
];

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function changeWords(now: number, before: number, unit?: 'minutes'): string {
  const d = now - before;
  if (d === 0) return 'same as the week before';
  const size = unit === 'minutes' ? `${Math.abs(d)} min` : String(Math.abs(d));
  return `${d > 0 ? 'up' : 'down'} ${size} on the week before`;
}

export function hoursAndMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function buildWeeklyReview(input: ReviewInputs, now: Date = new Date()): WeeklyReview {
  const t = input.thisWeek;
  const l = input.lastWeek;

  const metrics: ReviewMetric[] = ORDER.map((key) => ({
    key,
    label: LABELS[key],
    value: t[key],
    previous: l[key],
    change: changeWords(t[key], l[key], key === 'studyMinutes' ? 'minutes' : undefined),
    ...(key === 'studyMinutes' ? { unit: 'minutes' as const } : {}),
  }));

  const quiet = ORDER.every((k) => t[k] === 0);

  const observations: string[] = [];
  if (t.applicationsAdded > 0 && t.emailsSent === 0) {
    observations.push(
      `You added ${plural(t.applicationsAdded, 'application')} but sent no outreach email.`,
    );
  }
  if (t.emailsSent > 0) {
    observations.push(
      t.repliesReceived > 0
        ? `${plural(t.emailsSent, 'email')} sent and ${plural(t.repliesReceived, 'reply', 'replies')} came back.`
        : `${plural(t.emailsSent, 'email')} sent and no replies yet this week.`,
    );
  }
  if (t.interviewsReached > 0) {
    observations.push(`${plural(t.interviewsReached, 'application')} reached an interview round.`);
  }
  if (t.offers > 0) observations.push(`${plural(t.offers, 'offer')} this week.`);
  if (t.tasksDone > 0 && input.overdueTasks.length === 0) {
    observations.push(`${plural(t.tasksDone, 'task')} done and nothing overdue.`);
  }
  if (t.studyMinutes > 0 && l.studyMinutes > 0 && t.studyMinutes < l.studyMinutes / 2) {
    observations.push(
      `Study time was ${hoursAndMinutes(t.studyMinutes)}, under half of the week before (${hoursAndMinutes(l.studyMinutes)}).`,
    );
  }

  const actions: ReviewAction[] = [];

  if (input.overdueTasks.length > 0) {
    const first = input.overdueTasks[0];
    actions.push({
      id: 'overdue',
      title: `Clear ${plural(input.overdueTasks.length, 'overdue task')}`,
      detail: first
        ? `Oldest: "${first.title}"${input.overdueTasks.length > 1 ? ' and others' : ''}.`
        : '',
      href: '/today',
    });
  }

  const interviews = input.upcomingEvents.filter((e) =>
    /interview|oa|assessment|test/i.test(e.category),
  );
  const nextInterview = [...interviews].sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (nextInterview) {
    const days = Math.max(
      0,
      Math.ceil((Date.parse(nextInterview.startsAt) - now.getTime()) / 86_400_000),
    );
    actions.push({
      id: 'prepare',
      title: `Prepare for "${nextInterview.title}"`,
      detail:
        days === 0 ? 'It is today.' : days === 1 ? 'It is tomorrow.' : `It is in ${days} days.`,
      href: '/preparation',
    });
  }

  if (input.followUpsDue.length > 0) {
    actions.push({
      id: 'follow-ups',
      title: `Review ${plural(input.followUpsDue.length, 'follow-up')} due this week`,
      detail: 'They are written for you to confirm; none is sent without you.',
      href: '/off-campus',
    });
  }

  if (input.stalled.length > 0) {
    const s = input.stalled[0];
    actions.push({
      id: 'stalled',
      title: `Check on ${plural(input.stalled.length, 'application')} with no news`,
      detail: s
        ? `${s.company}, ${s.role}: nothing for ${s.daysQuiet} days${input.stalled.length > 1 ? ', and others' : ''}.`
        : '',
      href: '/applications',
    });
  }

  if (t.emailsSent === 0 && input.openApplications > 0) {
    actions.push({
      id: 'outreach',
      title: 'Send one outreach email',
      detail: 'No email went out this week. One a week keeps the pipeline moving.',
      href: '/off-campus',
    });
  }

  return { metrics, observations, nextWeek: actions.slice(0, 3), quiet };
}
