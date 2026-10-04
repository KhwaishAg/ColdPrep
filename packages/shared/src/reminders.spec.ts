import { describe, expect, it } from 'vitest';
import {
  describeOffset,
  normaliseOffsets,
  planReminders,
  reminderBody,
  remindAtFor,
} from './reminders';

const at = (iso: string) => new Date(iso);

describe('reminder timing (FR-045)', () => {
  it('computes an absolute reminder time from the event and the offset', () => {
    expect(remindAtFor(at('2026-10-10T10:00:00Z'), 60).toISOString()).toBe(
      '2026-10-10T09:00:00.000Z',
    );
    expect(remindAtFor(at('2026-10-10T10:00:00Z'), 1440).toISOString()).toBe(
      '2026-10-09T10:00:00.000Z',
    );
  });

  it('words an offset the way a student would say it', () => {
    expect(describeOffset(60)).toBe('1 hour before');
    expect(describeOffset(1440)).toBe('1 day before');
    expect(describeOffset(4320)).toBe('3 days before');
    expect(describeOffset(120)).toBe('2 hours before');
    expect(describeOffset(45)).toBe('45 minutes before');
  });

  it('cleans a list of offsets: whole, in range, unique, longest first, capped', () => {
    expect(normaliseOffsets([60, 60, 1440, 0, -5, 1.5, 999_999])).toEqual([1440, 60]);
    expect(normaliseOffsets([10, 20, 30, 40, 50, 60, 70])).toHaveLength(5);
  });

  it('leaves out a reminder whose time has already passed', () => {
    const now = at('2026-10-10T09:30:00Z');
    const starts = at('2026-10-10T10:00:00Z');
    // "1 hour before" would have been 09:00, which is gone; "10 minutes" is still ahead.
    expect(planReminders(starts, [60, 10], now).map((r) => r.offsetMinutes)).toEqual([10]);
  });

  it('keeps the offset beside the time, so a moved event can be rescheduled', () => {
    const [first] = planReminders(at('2026-10-20T10:00:00Z'), [1440], at('2026-10-10T00:00:00Z'));
    expect(first).toEqual({
      offsetMinutes: 1440,
      remindAt: at('2026-10-19T10:00:00Z'),
    });
  });

  describe('reminderBody', () => {
    const now = at('2026-10-10T04:30:00Z'); // 10:00 in India
    it('uses minutes, then hours, then a clock time', () => {
      expect(reminderBody(at('2026-10-10T04:50:00Z'), now)).toBe('Starts in 20 minutes');
      expect(reminderBody(at('2026-10-10T06:30:00Z'), now)).toBe('Starts in 2 hours');
      expect(reminderBody(at('2026-10-10T12:30:00Z'), now)).toBe('Starts today, 6:00 pm');
      expect(reminderBody(at('2026-10-11T04:30:00Z'), now)).toBe('Starts tomorrow, 10:00 am');
      expect(reminderBody(at('2026-10-14T04:30:00Z'), now)).toBe('Starts 14 Oct, 10:00 am');
    });
    it('does not say something negative about an event that has begun', () => {
      expect(reminderBody(at('2026-10-10T04:00:00Z'), now)).toBe('Starting now');
    });
  });
});
