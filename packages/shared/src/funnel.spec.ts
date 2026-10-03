import { describe, expect, it } from 'vitest';
import { buildFunnel, computeReadiness, furthestRank, type FunnelApplication } from './funnel';
import { rankOf, type StageEvent } from './stages';
import type { ApplicationChannel, ApplicationStage } from './enums';

let counter = 0;
const ev = (
  toStage: ApplicationStage,
  correctsEventId: string | null = null,
  id?: string,
): StageEvent => {
  counter += 1;
  return {
    id: id ?? `e${counter}`,
    type: correctsEventId ? 'STAGE_CORRECTED' : 'STAGE_CHANGED',
    toStage,
    occurredAt: new Date(Date.UTC(2026, 9, 1, 0, counter)),
    correctsEventId,
  };
};
const app = (channel: ApplicationChannel, ...stages: ApplicationStage[]): FunnelApplication => ({
  channel,
  events: stages.map((s) => ev(s)),
});

describe('furthestRank (§12.6: counts reconcile with events)', () => {
  it('is the furthest stage ever reached, not the current one', () => {
    expect(furthestRank([ev('APPLIED'), ev('OA_PPT'), ev('REJECTED')])).toBe(rankOf('OA_PPT'));
  });

  it('does not count an exit as progress', () => {
    expect(furthestRank([ev('APPLIED'), ev('REJECTED')])).toBe(rankOf('APPLIED'));
    expect(furthestRank([ev('SAVED'), ev('WITHDRAWN')])).toBe(rankOf('SAVED'));
  });

  it('ignores an event a correction superseded, so no phantom offer lingers', () => {
    const wrong = ev('OFFER', null, 'wrong');
    const fix = ev('TECHNICAL_INTERVIEW', 'wrong');
    expect(furthestRank([ev('APPLIED'), wrong, fix])).toBe(rankOf('TECHNICAL_INTERVIEW'));
  });

  it('is -1 when no stage was ever recorded', () => {
    expect(furthestRank([])).toBe(-1);
  });
});

describe('buildFunnel (UI 14)', () => {
  const apps = [
    app('OFF_CAMPUS', 'DISCOVERED', 'APPLIED'),
    app('OFF_CAMPUS', 'DISCOVERED', 'APPLIED', 'ACKNOWLEDGED', 'OA_PPT'),
    app(
      'ON_CAMPUS',
      'DISCOVERED',
      'APPLIED',
      'ACKNOWLEDGED',
      'OA_PPT',
      'TECHNICAL_INTERVIEW',
      'OFFER',
    ),
    app('ON_CAMPUS', 'DISCOVERED', 'SAVED'),
    app('ON_CAMPUS', 'DISCOVERED', 'APPLIED', 'OA_PPT', 'REJECTED'),
  ];

  it('counts applications that reached each step', () => {
    const rows = buildFunnel(apps);
    expect(rows.map((r) => [r.key, r.count])).toEqual([
      ['applied', 4],
      ['shortlisted', 3],
      ['assessment', 3],
      ['interview', 1],
      ['offer', 1],
    ]);
  });

  it('is cumulative: reaching the assessment counts as having passed shortlisting, even if skipped', () => {
    // A campus drive goes straight from APPLIED to OA_PPT.
    expect(buildFunnel([app('ON_CAMPUS', 'APPLIED', 'OA_PPT')]).map((r) => r.count)).toEqual([
      1, 1, 1, 0, 0,
    ]);
  });

  it('never increases down the funnel for applications that moved in order', () => {
    const ordered = [
      app('OFF_CAMPUS', 'APPLIED', 'ACKNOWLEDGED', 'OA_PPT'),
      app('OFF_CAMPUS', 'APPLIED', 'ACKNOWLEDGED'),
      app('OFF_CAMPUS', 'APPLIED'),
    ];
    const counts = buildFunnel(ordered).map((r) => r.count);
    expect([...counts].sort((a, b) => b - a)).toEqual(counts);
  });

  it('filters by channel', () => {
    expect(buildFunnel(apps, 'OFF_CAMPUS')[0]?.count).toBe(2);
    expect(buildFunnel(apps, 'ON_CAMPUS')[0]?.count).toBe(2);
    expect(buildFunnel(apps, 'REFERRAL')[0]?.count).toBe(0);
  });

  it('gives conversion from the previous step, and null where it is meaningless', () => {
    const rows = buildFunnel([
      app('OFF_CAMPUS', 'APPLIED', 'ACKNOWLEDGED'),
      app('OFF_CAMPUS', 'APPLIED'),
    ]);
    expect(rows[0]?.conversionFromPrevious).toBeNull();
    expect(rows[1]?.conversionFromPrevious).toBe(50);
    // Nothing reached the assessment, so offer-from-assessment has no denominator.
    expect(rows[4]?.conversionFromPrevious).toBeNull();
  });

  it('is all zeros, not an error, with no applications', () => {
    expect(buildFunnel([]).every((r) => r.count === 0 && r.conversionFromPrevious === null)).toBe(
      true,
    );
  });
});

describe('computeReadiness (UI 10: not a fake scientific measurement)', () => {
  it('is zero with nothing in play', () => {
    expect(computeReadiness({ activeApplications: 0, reachedAssessment: 0 }).score).toBe(0);
  });

  it('reaches 100 only when both targets are met, and caps there', () => {
    expect(computeReadiness({ activeApplications: 10, reachedAssessment: 4 }).score).toBe(100);
    expect(computeReadiness({ activeApplications: 50, reachedAssessment: 20 }).score).toBe(100);
  });

  it('is an even blend of the two parts', () => {
    expect(computeReadiness({ activeApplications: 10, reachedAssessment: 0 }).score).toBe(50);
    expect(computeReadiness({ activeApplications: 5, reachedAssessment: 2 }).score).toBe(50);
  });

  it('always carries a breakdown, so the number can be explained', () => {
    const r = computeReadiness({ activeApplications: 3, reachedAssessment: 1 });
    expect(r.components).toHaveLength(2);
    expect(r.components[0]?.detail).toMatch(/3 of 10/);
  });

  it('names the inputs that are not tracked yet instead of counting them as zero', () => {
    const r = computeReadiness({ activeApplications: 4, reachedAssessment: 1 });
    expect(r.pendingInputs).toEqual([
      'Preparation progress',
      'Upcoming assessments',
      'Historical performance',
    ]);
  });
});
