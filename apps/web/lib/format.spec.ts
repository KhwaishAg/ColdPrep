import { describe, expect, it } from 'vitest';
import { calendarDaysUntil, countdown, formatDuration, formatRate } from './format';
import { avatarTint, initials } from './utils';

/**
 * UI 11 wants a countdown beside every upcoming item. The interesting case is
 * the one a naive hours-based implementation gets wrong: at 11 p.m., an
 * interview at 9 a.m. tomorrow is ten hours away but it is still "Tomorrow",
 * because that is how a student reads it.
 */
describe('countdown', () => {
  const lateTonight = new Date('2026-03-10T23:00:00+05:30');

  it('says Tomorrow for the next calendar day, not "in 10 hours"', () => {
    expect(countdown(new Date('2026-03-11T09:00:00+05:30'), lateTonight)).toBe('Tomorrow');
  });

  it('counts hours within today', () => {
    const morning = new Date('2026-03-10T09:00:00+05:30');
    expect(countdown(new Date('2026-03-10T14:00:00+05:30'), morning)).toBe('In 5 hours');
    expect(countdown(new Date('2026-03-10T10:00:00+05:30'), morning)).toBe('In an hour');
  });

  it('says Now for something already due today', () => {
    const noon = new Date('2026-03-10T12:00:00+05:30');
    expect(countdown(new Date('2026-03-10T11:30:00+05:30'), noon)).toBe('Now');
  });

  it('phrases the near future in days and the further future in weeks', () => {
    expect(countdown(new Date('2026-03-13T10:00:00+05:30'), lateTonight)).toBe('In 3 days');
    expect(countdown(new Date('2026-03-19T10:00:00+05:30'), lateTonight)).toBe('Next week');
    expect(countdown(new Date('2026-03-31T10:00:00+05:30'), lateTonight)).toBe('In 3 weeks');
  });

  it('handles the past, which is what an overdue follow-up needs (FR-043)', () => {
    expect(countdown(new Date('2026-03-09T10:00:00+05:30'), lateTonight)).toBe('Yesterday');
    expect(countdown(new Date('2026-03-05T10:00:00+05:30'), lateTonight)).toBe('5 days ago');
  });

  it('falls back to a date beyond a month out', () => {
    expect(countdown(new Date('2026-06-01T10:00:00+05:30'), lateTonight)).toMatch(/Jun/);
  });
});

describe('calendarDaysUntil', () => {
  it('counts calendar days, not elapsed 24-hour periods', () => {
    const base = new Date('2026-03-10T23:30:00+05:30');
    expect(calendarDaysUntil(new Date('2026-03-11T00:30:00+05:30'), base)).toBe(1);
    expect(calendarDaysUntil(new Date('2026-03-10T00:30:00+05:30'), base)).toBe(0);
  });
});

describe('formatDuration', () => {
  it('reads the way a task estimate should', () => {
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(150)).toBe('2h 30m');
  });
});

describe('formatRate', () => {
  it('rounds to a whole percent', () => {
    expect(formatRate(9, 24)).toBe('38%');
  });

  it('shows an em dash rather than a misleading zero when there is no data', () => {
    expect(formatRate(0, 0)).toBe('—');
  });
});

describe('initials', () => {
  it('produces the two-letter form UI 33 specifies', () => {
    expect(initials('Amazon')).toBe('AM');
    expect(initials('ZS Associates')).toBe('ZA');
    expect(initials('Epsilon')).toBe('EP');
  });

  it('copes with punctuation, hyphens and extra words', () => {
    expect(initials('Zomato Ltd.')).toBe('ZL');
    expect(initials('Hewlett-Packard')).toBe('HP');
    expect(initials('   ')).toBe('?');
  });
});

describe('avatarTint', () => {
  it('is stable, so a company keeps its colour between sessions', () => {
    expect(avatarTint('Amazon')).toBe(avatarTint('Amazon'));
  });

  it('returns a token-based class pair, never a hard-coded colour', () => {
    expect(avatarTint('Microsoft')).toMatch(/^bg-tone-[a-z]+-surface text-tone-[a-z]+$/);
  });
});
