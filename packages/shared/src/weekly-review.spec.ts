import { describe, expect, it } from 'vitest';
import {
  buildWeeklyReview,
  hoursAndMinutes,
  type ReviewInputs,
  type WeekCounts,
} from './weekly-review';

const zero: WeekCounts = {
  applicationsAdded: 0,
  interviewsReached: 0,
  offers: 0,
  rejections: 0,
  emailsSent: 0,
  repliesReceived: 0,
  tasksDone: 0,
  studyMinutes: 0,
};
const NOW = new Date('2026-10-10T10:00:00Z');
const inputs = (over: Partial<ReviewInputs> = {}): ReviewInputs => ({
  thisWeek: { ...zero },
  lastWeek: { ...zero },
  overdueTasks: [],
  followUpsDue: [],
  upcomingEvents: [],
  stalled: [],
  openApplications: 0,
  ...over,
});

describe('the weekly review', () => {
  it('says so, and invents nothing, when the week was empty', () => {
    const r = buildWeeklyReview(inputs(), NOW);
    expect(r.quiet).toBe(true);
    expect(r.observations).toEqual([]);
    expect(r.nextWeek).toEqual([]);
    expect(r.metrics.every((m) => m.value === 0 && m.change === 'same as the week before')).toBe(
      true,
    );
  });

  it('compares each number with the week before, in words', () => {
    const r = buildWeeklyReview(
      inputs({
        thisWeek: { ...zero, applicationsAdded: 5, studyMinutes: 90, rejections: 1 },
        lastWeek: { ...zero, applicationsAdded: 2, studyMinutes: 150, rejections: 1 },
      }),
      NOW,
    );
    const by = Object.fromEntries(r.metrics.map((m) => [m.key, m]));
    expect(by.applicationsAdded?.change).toBe('up 3 on the week before');
    expect(by.studyMinutes?.change).toBe('down 60 min on the week before');
    expect(by.rejections?.change).toBe('same as the week before');
    expect(r.quiet).toBe(false);
  });

  it('notes applications added with no outreach, and replies against emails sent', () => {
    const a = buildWeeklyReview(inputs({ thisWeek: { ...zero, applicationsAdded: 2 } }), NOW);
    expect(a.observations).toContain('You added 2 applications but sent no outreach email.');
    const b = buildWeeklyReview(
      inputs({ thisWeek: { ...zero, emailsSent: 4, repliesReceived: 1 } }),
      NOW,
    );
    expect(b.observations).toContain('4 emails sent and 1 reply came back.');
    const c = buildWeeklyReview(inputs({ thisWeek: { ...zero, emailsSent: 3 } }), NOW);
    expect(c.observations).toContain('3 emails sent and no replies yet this week.');
  });

  it('puts overdue work first, then the next interview, and never more than three actions', () => {
    const r = buildWeeklyReview(
      inputs({
        overdueTasks: [{ id: 't1', title: 'Revise DBMS', dueAt: '2026-10-08T00:00:00Z' }],
        upcomingEvents: [
          {
            id: 'e2',
            title: 'Acme technical interview',
            startsAt: '2026-10-13T09:00:00Z',
            category: 'INTERVIEW',
          },
          { id: 'e1', title: 'Beta online test', startsAt: '2026-10-11T09:00:00Z', category: 'OA' },
        ],
        followUpsDue: [{ id: 'f1', company: 'Acme', scheduledAt: '2026-10-12T00:00:00Z' }],
        stalled: [{ id: 'a1', company: 'Gamma', role: 'SDE Intern', daysQuiet: 21 }],
        openApplications: 6,
      }),
      NOW,
    );
    expect(r.nextWeek).toHaveLength(3);
    expect(r.nextWeek.map((a) => a.id)).toEqual(['overdue', 'prepare', 'follow-ups']);
    expect(r.nextWeek[0]?.detail).toContain('Revise DBMS');
    expect(r.nextWeek[1]?.title).toBe('Prepare for "Beta online test"');
    expect(r.nextWeek[1]?.detail).toBe('It is tomorrow.');
  });

  it('suggests a stalled application and one outreach email only when they are true', () => {
    const r = buildWeeklyReview(
      inputs({
        stalled: [{ id: 'a1', company: 'Gamma', role: 'SDE Intern', daysQuiet: 21 }],
        openApplications: 3,
      }),
      NOW,
    );
    expect(r.nextWeek.map((a) => a.id)).toEqual(['stalled', 'outreach']);
    expect(r.nextWeek[0]?.detail).toBe('Gamma, SDE Intern: nothing for 21 days.');
    const none = buildWeeklyReview(inputs({ openApplications: 0 }), NOW);
    expect(none.nextWeek).toEqual([]);
    const sent = buildWeeklyReview(
      inputs({ thisWeek: { ...zero, emailsSent: 1 }, openApplications: 3 }),
      NOW,
    );
    expect(sent.nextWeek.find((a) => a.id === 'outreach')).toBeUndefined();
  });

  it('formats study time as hours and minutes', () => {
    expect(hoursAndMinutes(45)).toBe('45 min');
    expect(hoursAndMinutes(120)).toBe('2 h');
    expect(hoursAndMinutes(135)).toBe('2 h 15 min');
  });
});
