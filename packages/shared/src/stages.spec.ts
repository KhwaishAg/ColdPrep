import { describe, expect, it } from 'vitest';
import { APPLICATION_STAGES } from './enums';
import {
  classifyChange,
  deriveStage,
  isTerminal,
  outcomeFor,
  planStageChange,
  type StageEvent,
} from './stages';

describe('classifyChange (SRS 3.6)', () => {
  it('allows forward moves, including skipping stages', () => {
    expect(classifyChange('SAVED', 'APPLIED')).toBe('FORWARD');
    // A campus drive goes straight to the assessment; there is no required path.
    expect(classifyChange('DISCOVERED', 'OA_PPT')).toBe('FORWARD');
    expect(classifyChange('CONTACTED', 'TECHNICAL_INTERVIEW')).toBe('FORWARD');
  });

  it('treats a rejection or withdrawal as an exit, from any live stage', () => {
    for (const stage of APPLICATION_STAGES.filter((s) => !isTerminal(s))) {
      expect(classifyChange(stage, 'REJECTED')).toBe('EXIT');
      expect(classifyChange(stage, 'WITHDRAWN')).toBe('EXIT');
    }
  });

  it('treats any backward move as a correction, never a normal change', () => {
    expect(classifyChange('HR_INTERVIEW', 'OA_PPT')).toBe('CORRECTION');
    expect(classifyChange('OFFER', 'APPLIED')).toBe('CORRECTION');
  });

  it('treats leaving a terminal stage as a correction', () => {
    expect(classifyChange('REJECTED', 'TECHNICAL_INTERVIEW')).toBe('CORRECTION');
    expect(classifyChange('WITHDRAWN', 'APPLIED')).toBe('CORRECTION');
    expect(classifyChange('ACCEPTED', 'OFFER')).toBe('CORRECTION');
  });

  it('lets applied and contacted swap, as a correction rather than a regression', () => {
    expect(classifyChange('APPLIED', 'CONTACTED')).toBe('CORRECTION');
    expect(classifyChange('CONTACTED', 'APPLIED')).toBe('CORRECTION');
  });

  it('reports no change for the same stage', () => {
    expect(classifyChange('OA_PPT', 'OA_PPT')).toBe('NONE');
  });

  it('classifies every ordered pair without throwing', () => {
    for (const from of APPLICATION_STAGES) {
      for (const to of APPLICATION_STAGES) {
        expect(['FORWARD', 'EXIT', 'CORRECTION', 'NONE']).toContain(classifyChange(from, to));
      }
    }
  });
});

describe('planStageChange (FR-015, NFR-015)', () => {
  it('records a forward move as STAGE_CHANGED', () => {
    expect(planStageChange('APPLIED', 'OA_PPT')).toMatchObject({
      eventType: 'STAGE_CHANGED',
      outcome: 'IN_PROGRESS',
    });
  });

  it('records a backward move as STAGE_CORRECTED, so history is preserved', () => {
    expect(planStageChange('OFFER', 'TECHNICAL_INTERVIEW').eventType).toBe('STAGE_CORRECTED');
  });

  it('records nothing when nothing changes', () => {
    expect(planStageChange('SAVED', 'SAVED').eventType).toBeNull();
  });
});

describe('outcomeFor', () => {
  it('derives the coarse outcome the CRM filters on', () => {
    expect(outcomeFor('SAVED')).toBe('PENDING');
    expect(outcomeFor('OA_PPT')).toBe('IN_PROGRESS');
    expect(outcomeFor('OFFER')).toBe('OFFER');
    expect(outcomeFor('REJECTED')).toBe('REJECTED');
    expect(outcomeFor('WITHDRAWN')).toBe('WITHDRAWN');
  });
});

describe('deriveStage (NFR-015: the events are the record)', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 9, 3, 12, minute));
  const event = (
    id: string,
    toStage: StageEvent['toStage'],
    minute: number,
    correctsEventId: string | null = null,
  ): StageEvent => ({
    id,
    type: correctsEventId ? 'STAGE_CORRECTED' : 'STAGE_CHANGED',
    toStage,
    occurredAt: at(minute),
    correctsEventId,
  });

  it('is the latest stage reached', () => {
    expect(deriveStage([event('a', 'APPLIED', 1), event('b', 'OA_PPT', 5)])).toBe('OA_PPT');
  });

  it('ignores an event that a later correction supersedes', () => {
    // Moved to OFFER by mistake, then corrected back. The wrong event stays in
    // the history but no longer counts.
    const events = [
      event('a', 'TECHNICAL_INTERVIEW', 1),
      event('b', 'OFFER', 2),
      event('c', 'TECHNICAL_INTERVIEW', 3, 'b'),
    ];
    expect(deriveStage(events)).toBe('TECHNICAL_INTERVIEW');
    expect(events).toHaveLength(3);
  });

  it('lets a correction recorded in the same instant win over what it corrects', () => {
    const events = [event('a', 'OFFER', 5), event('b', 'HR_INTERVIEW', 5, 'a')];
    expect(deriveStage(events)).toBe('HR_INTERVIEW');
  });

  it('ignores events that carry no stage, such as notes', () => {
    const note: StageEvent = {
      id: 'n',
      type: 'NOTE_ADDED',
      toStage: null,
      occurredAt: at(9),
      correctsEventId: null,
    };
    expect(deriveStage([event('a', 'APPLIED', 1), note])).toBe('APPLIED');
  });

  it('returns null when there are no stage events', () => {
    expect(deriveStage([])).toBeNull();
  });
});
