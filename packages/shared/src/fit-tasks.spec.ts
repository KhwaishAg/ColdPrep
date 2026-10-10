import { describe, expect, it } from 'vitest';
import type { FitGap } from './fit';
import { taskFromGap } from './fit-tasks';
import { taskSchema } from './schemas/tasks';

const gap = (over: Partial<FitGap> = {}): FitGap => ({
  requirementId: 'r1',
  requirement: 'Kubernetes',
  rawText: 'Experience with Kubernetes in production',
  isMandatory: true,
  severity: 'HIGH',
  reason: 'Your profile shows no Kubernetes.',
  suggestion: 'Deploy one of your projects on a local cluster and write down what you did.',
  ...over,
});

describe('a fit gap as a task', () => {
  it('names the requirement, quotes the posting, and keeps the check’s own advice', () => {
    const t = taskFromGap(gap(), { companyId: 'c1', roleTitle: 'Backend intern' });
    expect(t.title).toBe('Close the gap: Kubernetes');
    expect(t.description).toContain('For the Backend intern role.');
    expect(t.description).toContain('Experience with Kubernetes in production');
    expect(t.description).toContain('Deploy one of your projects');
    expect(t.companyId).toBe('c1');
    expect(t.category).toBe('PREPARATION');
  });

  it('puts a must-have first and a plus last', () => {
    expect(taskFromGap(gap(), {}).priority).toBe('MUST_DO');
    expect(taskFromGap(gap({ isMandatory: false, severity: 'MEDIUM' }), {}).priority).toBe(
      'SHOULD_DO',
    );
    expect(taskFromGap(gap({ isMandatory: false, severity: 'LOW' }), {}).priority).toBe('IF_TIME');
  });

  it('is always a task the API will accept, however long the posting’s words are', () => {
    const long = 'x'.repeat(900);
    const t = taskFromGap(gap({ requirement: long, rawText: long, reason: long }), {});
    expect(taskSchema.safeParse(t).success).toBe(true);
    expect(t.title.length).toBeLessThanOrEqual(200);
  });
});
