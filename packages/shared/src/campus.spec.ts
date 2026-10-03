import { describe, expect, it } from 'vitest';
import {
  applicationStageFor,
  calendarCategoryFor,
  countCampus,
  currentStageName,
  type DriveFacts,
} from './campus';

const none: DriveFacts = { stages: [], events: [], reachedInterview: false, reachedOffer: false };
const drive = (over: Partial<DriveFacts>): DriveFacts => ({ ...none, ...over });

describe('countCampus (FR-014)', () => {
  it('is all zeros for no drives', () => {
    expect(countCampus([])).toEqual({
      opportunities: 0,
      oasReceived: 0,
      oasAttempted: 0,
      oasCleared: 0,
      interviews: 0,
      offers: 0,
    });
  });

  it('counts an OA as received once scheduled, attempted once attended, cleared once cleared', () => {
    const scheduled = drive({
      stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'PENDING' }],
      events: [{ type: 'ONLINE_ASSESSMENT', attendance: 'REGISTERED' }],
    });
    const attended = drive({
      stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'PENDING' }],
      events: [{ type: 'ONLINE_ASSESSMENT', attendance: 'ATTENDED' }],
    });
    const cleared = drive({
      stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'CLEARED' }],
      events: [{ type: 'ONLINE_ASSESSMENT', attendance: 'ATTENDED' }],
    });

    expect(countCampus([scheduled])).toMatchObject({
      oasReceived: 1,
      oasAttempted: 0,
      oasCleared: 0,
    });
    expect(countCampus([attended])).toMatchObject({
      oasReceived: 1,
      oasAttempted: 1,
      oasCleared: 0,
    });
    expect(countCampus([cleared])).toMatchObject({
      oasReceived: 1,
      oasAttempted: 1,
      oasCleared: 1,
    });
  });

  it('does not count a missed OA as attempted, nor a default pending stage as received', () => {
    const missed = drive({
      stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'PENDING' }],
      events: [{ type: 'ONLINE_ASSESSMENT', attendance: 'MISSED' }],
    });
    const untouched = drive({ stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'PENDING' }] });
    expect(countCampus([missed])).toMatchObject({ oasReceived: 1, oasAttempted: 0 });
    expect(countCampus([untouched])).toMatchObject({ oasReceived: 0, oasAttempted: 0 });
  });

  it('counts a result recorded without an event as received and attempted', () => {
    const result = drive({ stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'NOT_CLEARED' }] });
    expect(countCampus([result])).toMatchObject({ oasReceived: 1, oasAttempted: 1, oasCleared: 0 });
  });

  it('counts interviews per drive, not per round', () => {
    const twoRounds = drive({
      events: [
        { type: 'TECHNICAL_INTERVIEW', attendance: 'ATTENDED' },
        { type: 'HR_INTERVIEW', attendance: 'REGISTERED' },
      ],
    });
    const reachedOnly = drive({ reachedInterview: true });
    const noInterview = drive({ events: [{ type: 'PPT', attendance: 'ATTENDED' }] });
    expect(countCampus([twoRounds, reachedOnly, noInterview]).interviews).toBe(2);
  });

  it('counts offers only when the offer is still in force', () => {
    expect(countCampus([drive({ reachedOffer: true }), drive({})]).offers).toBe(1);
  });

  it('counts every drive as an opportunity', () => {
    expect(countCampus([none, none, none]).opportunities).toBe(3);
  });
});

describe('currentStageName', () => {
  const stages = [
    { name: 'PPT', outcome: 'CLEARED' as const, sortOrder: 0 },
    { name: 'Online assessment', outcome: 'PENDING' as const, sortOrder: 1 },
    { name: 'HR interview', outcome: 'PENDING' as const, sortOrder: 2 },
  ];
  it('is the first stage still awaiting a result', () => {
    expect(currentStageName(stages, 'OA_PPT')).toBe('Online assessment');
  });
  it('is Offer once there is an offer', () => {
    expect(currentStageName(stages, 'OFFER')).toBe('Offer');
  });
  it('falls back to the last stage when everything is decided', () => {
    const done = stages.map((s) => ({ ...s, outcome: 'CLEARED' as const }));
    expect(currentStageName(done, 'HR_INTERVIEW')).toBe('HR interview');
  });
});

describe('event mappings', () => {
  it('maps event types to application stages', () => {
    expect(applicationStageFor('PPT')).toBe('OA_PPT');
    expect(applicationStageFor('ONLINE_ASSESSMENT')).toBe('OA_PPT');
    expect(applicationStageFor('MANAGERIAL_INTERVIEW')).toBe('TECHNICAL_INTERVIEW');
    expect(applicationStageFor('HR_INTERVIEW')).toBe('HR_INTERVIEW');
    expect(applicationStageFor('RESULT_ANNOUNCEMENT')).toBeNull();
  });
  it('uses the fixed calendar colours (UI 23)', () => {
    expect(calendarCategoryFor('PPT')).toBe('PPT');
    expect(calendarCategoryFor('ONLINE_ASSESSMENT')).toBe('ONLINE_ASSESSMENT');
    expect(calendarCategoryFor('TECHNICAL_INTERVIEW')).toBe('INTERVIEW');
  });
});
