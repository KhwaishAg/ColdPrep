import { describe, expect, it } from 'vitest';
import {
  ORDER_STEP,
  belongsToToday,
  dayBounds,
  isOverdue,
  isValidTimeZone,
  needsRebalance,
  orderBetween,
  rebalancedOrders,
  todayProgress,
  type TodayTask,
} from './tasks';

const at = (iso: string) => new Date(iso);

describe("the student's day", () => {
  it('finds the local day in India, five and a half hours ahead of UTC', () => {
    // 22:00 UTC on 3 Oct is already 03:30 on 4 Oct in India.
    const day = dayBounds(at('2026-10-03T22:00:00Z'), 'Asia/Kolkata');
    expect(day.key).toBe('2026-10-04');
    expect(day.start.toISOString()).toBe('2026-10-03T18:30:00.000Z');
    expect(day.end.toISOString()).toBe('2026-10-04T18:30:00.000Z');
  });

  it('keeps a 23:00 task on today for the student even though UTC has moved on', () => {
    const day = dayBounds(at('2026-10-04T10:00:00Z'), 'Asia/Kolkata'); // 15:30 local on the 4th
    const dueLate = at('2026-10-04T17:30:00Z'); // 23:00 local on the 4th
    expect(dueLate.getTime()).toBeGreaterThanOrEqual(day.start.getTime());
    expect(dueLate.getTime()).toBeLessThan(day.end.getTime());
  });

  it('handles a zone behind UTC and a daylight-saving boundary', () => {
    const la = dayBounds(at('2026-10-04T05:00:00Z'), 'America/Los_Angeles'); // still the 3rd there
    expect(la.key).toBe('2026-10-03');
    expect(la.start.toISOString()).toBe('2026-10-03T07:00:00.000Z');
    // Clocks go back on 1 Nov 2026: that local day is 25 hours long.
    const fallBack = dayBounds(at('2026-11-01T12:00:00Z'), 'America/Los_Angeles');
    expect(fallBack.end.getTime() - fallBack.start.getTime()).toBe(25 * 3_600_000);
  });

  it('falls back to India for a zone it does not know', () => {
    expect(isValidTimeZone('Not/AZone')).toBe(false);
    expect(dayBounds(at('2026-10-04T10:00:00Z'), 'Not/AZone').key).toBe('2026-10-04');
  });
});

describe('ordering a dragged card (FR-053)', () => {
  it('places a card between its neighbours, at either end, or alone', () => {
    expect(orderBetween(1000, 2000)).toBe(1500);
    expect(orderBetween(null, 500)).toBe(500 - ORDER_STEP);
    expect(orderBetween(3000, null)).toBe(3000 + ORDER_STEP);
    expect(orderBetween(null, null)).toBe(0);
  });

  it('survives many drops into the same gap, then asks for a renumber', () => {
    let lo = 0;
    const hi = 1024;
    let drops = 0;
    // Always drop just above the previous card: the gap halves every time.
    while (!needsRebalance(lo, hi) && drops < 100) {
      lo = orderBetween(lo, hi);
      drops += 1;
    }
    expect(drops).toBeGreaterThan(20);
    expect(drops).toBeLessThan(100);
    expect(rebalancedOrders(3)).toEqual([0, ORDER_STEP, 2 * ORDER_STEP]);
  });
});

describe('the Today list (FR-052)', () => {
  const day = dayBounds(at('2026-10-04T05:00:00Z'), 'Asia/Kolkata'); // 4 Oct, 10:30 local
  const base: TodayTask = {
    id: 't',
    status: 'OPEN',
    priority: 'SHOULD_DO',
    dueAt: null,
    completedAt: null,
    inTodayColumn: false,
  };

  it('includes what is due today and what is overdue, not what is due later', () => {
    expect(belongsToToday({ ...base, dueAt: at('2026-10-04T12:00:00Z') }, day)).toBe(true);
    expect(belongsToToday({ ...base, dueAt: at('2026-10-01T12:00:00Z') }, day)).toBe(true);
    expect(belongsToToday({ ...base, dueAt: at('2026-10-05T12:00:00Z') }, day)).toBe(false);
    expect(belongsToToday({ ...base }, day)).toBe(false);
  });

  it('includes whatever is pulled into the Today column, due or not', () => {
    expect(belongsToToday({ ...base, inTodayColumn: true }, day)).toBe(true);
    expect(
      belongsToToday({ ...base, inTodayColumn: true, dueAt: at('2026-10-20T00:00:00Z') }, day),
    ).toBe(true);
  });

  it('keeps what was finished today, so progress does not shrink as it is ticked off', () => {
    const done = { ...base, status: 'DONE' as const, completedAt: at('2026-10-04T04:00:00Z') };
    expect(belongsToToday(done, day)).toBe(true);
    expect(belongsToToday({ ...done, completedAt: at('2026-10-02T04:00:00Z') }, day)).toBe(false);
    expect(
      belongsToToday({ ...base, status: 'CANCELLED', dueAt: at('2026-10-04T06:00:00Z') }, day),
    ).toBe(false);
  });

  it('calls only an open task with an earlier due date overdue', () => {
    expect(isOverdue({ status: 'OPEN', dueAt: at('2026-10-03T12:00:00Z') }, day)).toBe(true);
    expect(isOverdue({ status: 'OPEN', dueAt: at('2026-10-04T12:00:00Z') }, day)).toBe(false);
    expect(isOverdue({ status: 'DONE', dueAt: at('2026-10-01T12:00:00Z') }, day)).toBe(false);
    expect(isOverdue({ status: 'OPEN', dueAt: null }, day)).toBe(false);
  });

  it('counts progress as done out of all of today', () => {
    expect(
      todayProgress([
        { status: 'DONE' },
        { status: 'DONE' },
        { status: 'OPEN' },
        { status: 'IN_PROGRESS' },
      ]),
    ).toEqual({
      done: 2,
      total: 4,
    });
    expect(todayProgress([])).toEqual({ done: 0, total: 0 });
  });
});
