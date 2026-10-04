import { describe, expect, it } from 'vitest';
import {
  addMonths,
  dayHeading,
  dayKey,
  groupByDay,
  monthGrid,
  occursOn,
  rangeFor,
  shiftAnchor,
  startOfWeek,
  titleFor,
  weekDays,
} from './calendar-utils';

// Local-time constructors throughout: the views are in the student's own zone.
const d = (y: number, m: number, day: number, h = 0, min = 0) => new Date(y, m - 1, day, h, min);
const iso = (date: Date) => date.toISOString();

describe('weeks and months', () => {
  it('starts weeks on Monday', () => {
    expect(dayKey(startOfWeek(d(2026, 10, 7)))).toBe('2026-10-05'); // a Wednesday
    expect(dayKey(startOfWeek(d(2026, 10, 11)))).toBe('2026-10-05'); // the Sunday after
    expect(dayKey(startOfWeek(d(2026, 10, 5)))).toBe('2026-10-05'); // a Monday itself
  });

  it('draws a month as six whole weeks, padded with the neighbouring months', () => {
    const grid = monthGrid(d(2026, 10, 15));
    expect(grid).toHaveLength(42);
    expect(dayKey(grid[0] as Date)).toBe('2026-09-28'); // 1 Oct 2026 is a Thursday
    expect(dayKey(grid[41] as Date)).toBe('2026-11-08');
    expect(grid.filter((x) => x.getMonth() === 9)).toHaveLength(31);
  });

  it('pages by month without skipping a short one', () => {
    expect(dayKey(addMonths(d(2026, 1, 31), 1))).toBe('2026-02-01');
    expect(dayKey(shiftAnchor('month', d(2026, 12, 20), 1))).toBe('2027-01-01');
    expect(dayKey(shiftAnchor('week', d(2026, 10, 7), -1))).toBe('2026-09-30');
  });

  it('gives each view the window of events it needs', () => {
    const week = rangeFor('week', d(2026, 10, 7));
    expect(dayKey(week.from)).toBe('2026-10-05');
    expect(dayKey(week.to)).toBe('2026-10-12'); // exclusive
    expect(weekDays(d(2026, 10, 7))).toHaveLength(7);

    const month = rangeFor('month', d(2026, 10, 15));
    expect(dayKey(month.from)).toBe('2026-09-28');
    expect(dayKey(month.to)).toBe('2026-11-09');

    const agenda = rangeFor('agenda', d(2026, 10, 7, 15));
    expect(dayKey(agenda.from)).toBe('2026-10-07');
    expect(dayKey(agenda.to)).toBe('2026-11-07');
  });

  it('titles each view', () => {
    expect(titleFor('month', d(2026, 10, 15))).toBe('October 2026');
    expect(titleFor('week', d(2026, 10, 7))).toBe('5 Oct – 11 Oct, 2026');
  });
});

describe('which events fall on a day', () => {
  it('puts an event on its own day, and not the next', () => {
    const event = { startsAt: iso(d(2026, 10, 7, 10)), endsAt: null };
    expect(occursOn(event, d(2026, 10, 7))).toBe(true);
    expect(occursOn(event, d(2026, 10, 8))).toBe(false);
    expect(occursOn(event, d(2026, 10, 6))).toBe(false);
  });

  it('shows an event that runs past midnight on both days', () => {
    const event = { startsAt: iso(d(2026, 10, 7, 22)), endsAt: iso(d(2026, 10, 8, 1)) };
    expect(occursOn(event, d(2026, 10, 7))).toBe(true);
    expect(occursOn(event, d(2026, 10, 8))).toBe(true);
    expect(occursOn(event, d(2026, 10, 9))).toBe(false);
  });

  it('does not put an event ending exactly at midnight on the next day', () => {
    const event = { startsAt: iso(d(2026, 10, 7, 20)), endsAt: iso(d(2026, 10, 8, 0)) };
    expect(occursOn(event, d(2026, 10, 7))).toBe(true);
    expect(occursOn(event, d(2026, 10, 8))).toBe(false);
  });

  it('groups by local day, earliest first', () => {
    const days = weekDays(d(2026, 10, 7));
    const events = [
      { id: 'b', startsAt: iso(d(2026, 10, 7, 15)), endsAt: null },
      { id: 'a', startsAt: iso(d(2026, 10, 7, 9)), endsAt: null },
      { id: 'c', startsAt: iso(d(2026, 10, 9, 11)), endsAt: null },
    ];
    const grouped = groupByDay(events, days);
    expect(grouped.get('2026-10-07')?.map((e) => e.id)).toEqual(['a', 'b']);
    expect(grouped.get('2026-10-09')?.map((e) => e.id)).toEqual(['c']);
    expect(grouped.get('2026-10-08')).toEqual([]);
  });
});

describe('dayHeading', () => {
  const now = d(2026, 10, 7, 14);
  it('says today and tomorrow, then the date', () => {
    expect(dayHeading(d(2026, 10, 7), now)).toBe('Today');
    expect(dayHeading(d(2026, 10, 8), now)).toBe('Tomorrow');
    expect(dayHeading(d(2026, 10, 6), now)).toBe('Yesterday');
    expect(dayHeading(d(2026, 10, 12), now)).toMatch(/Mon,? 12 Oct/);
  });
});
