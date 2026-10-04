import { describe, expect, it } from 'vitest';
import {
  activitySeries,
  breakdown,
  bucketFor,
  bucketStart,
  campusStats,
  cohortFor,
  compareChannels,
  computeFunnel,
  computeInsights,
  computeMetrics,
  milestones,
  preparationWeeks,
  reachedAt,
  resolvePeriod,
  type AnalyticsApplication,
  type AnalyticsDrive,
  type AnalyticsFilters,
} from './analytics';
import type { ApplicationChannel, ApplicationStage } from './enums';
import type { StageEvent } from './stages';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-10-15T12:00:00Z');
const ALL: AnalyticsFilters = { channel: 'ALL' };

let counter = 0;
const ev = (
  toStage: ApplicationStage,
  iso: string,
  correctsEventId: string | null = null,
): StageEvent => {
  counter += 1;
  return {
    id: `e${counter}`,
    type: correctsEventId ? 'STAGE_CORRECTED' : 'STAGE_CHANGED',
    toStage,
    occurredAt: at(iso),
    correctsEventId,
  };
};

function app(
  id: string,
  events: StageEvent[],
  over: Partial<
    Pick<AnalyticsApplication, 'channel' | 'companyId' | 'companyName' | 'title' | 'type'>
  > = {},
): AnalyticsApplication {
  return {
    id,
    channel: 'OFF_CAMPUS' as ApplicationChannel,
    companyId: `co-${id}`,
    companyName: `Company ${id}`,
    title: 'Backend intern',
    type: 'INTERNSHIP',
    stage: 'APPLIED',
    events,
    ...over,
  };
}

const WINDOW = { from: at('2026-09-16T00:00:00Z'), to: at('2026-10-16T00:00:00Z') };

describe('periods', () => {
  it('names the last 30 days, ending at the end of today, with the same length before', () => {
    const p = resolvePeriod('30d', NOW);
    expect(p.label).toBe('Last 30 days');
    expect(p.to.toISOString()).toBe('2026-10-16T00:00:00.000Z');
    expect(p.from.toISOString()).toBe('2026-09-16T00:00:00.000Z');
    expect(p.previous?.from.toISOString()).toBe('2026-08-17T00:00:00.000Z');
    expect(p.previous?.to.toISOString()).toBe('2026-09-16T00:00:00.000Z');
  });

  it('has no previous period for all time, and starts at the first activity', () => {
    const p = resolvePeriod('all', NOW, undefined, at('2026-08-03T09:00:00Z'));
    expect(p.previous).toBeNull();
    expect(p.from.toISOString()).toBe('2026-08-03T00:00:00.000Z');
  });

  it('takes a custom range inclusive of its last day', () => {
    const p = resolvePeriod('custom', NOW, {
      from: at('2026-10-01T00:00:00Z'),
      to: at('2026-10-07T00:00:00Z'),
    });
    expect(p.from.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(p.to.toISOString()).toBe('2026-10-08T00:00:00.000Z');
    expect(p.previous?.from.toISOString()).toBe('2026-09-24T00:00:00.000Z');
  });
});

describe('when an application reached a stage', () => {
  it('is cumulative: reaching the interview means having applied, at the earliest such time', () => {
    const events = [
      ev('DISCOVERED', '2026-09-01T00:00:00Z'),
      ev('OA_PPT', '2026-09-20T00:00:00Z'),
      ev('TECHNICAL_INTERVIEW', '2026-09-25T00:00:00Z'),
    ];
    expect(reachedAt(events, 'APPLIED')?.toISOString()).toBe('2026-09-20T00:00:00.000Z');
    expect(reachedAt(events, 'TECHNICAL_INTERVIEW')?.toISOString()).toBe(
      '2026-09-25T00:00:00.000Z',
    );
    expect(reachedAt(events, 'OFFER')).toBeNull();
  });

  it('ignores a stage that a correction replaced, so no phantom offer is left', () => {
    const offer = ev('OFFER', '2026-10-01T00:00:00Z');
    const events = [
      ev('APPLIED', '2026-09-20T00:00:00Z'),
      offer,
      ev('HR_INTERVIEW', '2026-10-02T00:00:00Z', offer.id),
    ];
    expect(reachedAt(events, 'OFFER')).toBeNull();
    expect(reachedAt(events, 'HR_INTERVIEW')).not.toBeNull();
  });

  it('does not count a rejection as progress', () => {
    const events = [ev('APPLIED', '2026-09-20T00:00:00Z'), ev('REJECTED', '2026-09-25T00:00:00Z')];
    expect(milestones(events).applied).not.toBeNull();
    expect(milestones(events).responded).toBeNull();
    expect(milestones(events).exited?.toISOString()).toBe('2026-09-25T00:00:00.000Z');
  });
});

describe('the cohort and the headline numbers (FR-070)', () => {
  // Hand-built: ten applications sent in the window.
  const apps = [
    app('1', [ev('APPLIED', '2026-09-20T00:00:00Z')]), // sent, no reply
    app('2', [ev('APPLIED', '2026-09-21T00:00:00Z')]),
    app('3', [ev('APPLIED', '2026-09-22T00:00:00Z'), ev('REJECTED', '2026-09-30T00:00:00Z')]),
    app('4', [ev('APPLIED', '2026-09-23T00:00:00Z'), ev('ACKNOWLEDGED', '2026-09-26T00:00:00Z')]),
    app('5', [ev('APPLIED', '2026-09-24T00:00:00Z'), ev('ACKNOWLEDGED', '2026-09-28T00:00:00Z')]),
    app('6', [
      ev('APPLIED', '2026-09-25T00:00:00Z'),
      ev('ACKNOWLEDGED', '2026-09-29T00:00:00Z'),
      ev('OA_PPT', '2026-10-01T00:00:00Z'),
    ]),
    app('7', [
      ev('APPLIED', '2026-09-26T00:00:00Z'),
      ev('OA_PPT', '2026-10-02T00:00:00Z'),
      ev('TECHNICAL_INTERVIEW', '2026-10-06T00:00:00Z'),
    ]),
    app('8', [
      ev('APPLIED', '2026-09-27T00:00:00Z'),
      ev('ACKNOWLEDGED', '2026-09-30T00:00:00Z'),
      ev('TECHNICAL_INTERVIEW', '2026-10-05T00:00:00Z'),
      ev('OFFER', '2026-10-12T00:00:00Z'),
    ]),
    app('9', [
      ev('APPLIED', '2026-09-28T00:00:00Z'),
      ev('ACKNOWLEDGED', '2026-10-01T00:00:00Z'),
      ev('TECHNICAL_INTERVIEW', '2026-10-07T00:00:00Z'),
      ev('REJECTED', '2026-10-10T00:00:00Z'),
    ]),
    app('10', [ev('DISCOVERED', '2026-09-29T00:00:00Z'), ev('SAVED', '2026-09-30T00:00:00Z')]), // never sent
    app('old', [ev('APPLIED', '2026-08-01T00:00:00Z'), ev('OFFER', '2026-08-20T00:00:00Z')]), // before the window
  ];

  it('counts only applications actually sent in the window', () => {
    const cohort = cohortFor(apps, ALL, WINDOW);
    expect(cohort.map((a) => a.id)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  });

  it('matches a count made by hand from the events', () => {
    const m = computeMetrics(cohortFor(apps, ALL, WINDOW));
    // Sent: 9. Reached a reply or beyond: 4,5,6,7,8,9 = 6. Reached an interview: 7,8,9 = 3. Offer: 8 = 1.
    expect(m).toMatchObject({ applied: 9, responded: 6, interviews: 3, offers: 1 });
    expect(m.responseRate).toEqual({ numerator: 6, denominator: 9, value: 6 / 9 });
    expect(m.interviewRate.value).toBeCloseTo(3 / 9);
    expect(m.offerRate.value).toBeCloseTo(1 / 9);
    // Between steps (FR-070): application to response, response to interview, interview to offer.
    expect(m.applicationToResponse.value).toBeCloseTo(6 / 9);
    expect(m.responseToInterview.value).toBeCloseTo(3 / 6);
    expect(m.interviewToOffer.value).toBeCloseTo(1 / 3);
  });

  it('agrees with the funnel built from the same applications', () => {
    const cohort = cohortFor(apps, ALL, WINDOW);
    const funnel = computeFunnel(cohort);
    const m = computeMetrics(cohort);
    const counts = Object.fromEntries(funnel.map((r) => [r.key, r.count]));
    expect(counts.applied).toBe(m.applied);
    expect(counts.shortlisted).toBe(m.responded);
    expect(counts.interview).toBe(m.interviews);
    expect(counts.offer).toBe(m.offers);
  });

  it('says there is no rate, rather than 0%, when nothing was sent', () => {
    const m = computeMetrics([]);
    expect(m.responseRate.value).toBeNull();
    expect(m.responseToInterview.value).toBeNull();
  });

  it('does not count an offer that was corrected away', () => {
    const offer = ev('OFFER', '2026-10-01T00:00:00Z');
    const corrected = app('x', [
      ev('APPLIED', '2026-09-20T00:00:00Z'),
      offer,
      ev('HR_INTERVIEW', '2026-10-02T00:00:00Z', offer.id),
    ]);
    expect(computeMetrics([corrected]).offers).toBe(0);
  });

  it('filters by channel, company and role', () => {
    const mixed = [
      app('a', [ev('APPLIED', '2026-09-20T00:00:00Z')], {
        channel: 'ON_CAMPUS',
        companyId: 'acme',
        title: 'Data analyst',
      }),
      app('b', [ev('APPLIED', '2026-09-20T00:00:00Z')], {
        channel: 'OFF_CAMPUS',
        companyId: 'acme',
        title: 'Backend intern',
      }),
      app('c', [ev('APPLIED', '2026-09-20T00:00:00Z')], {
        channel: 'OFF_CAMPUS',
        companyId: 'globex',
        title: 'Backend intern',
      }),
    ];
    const ids = (f: AnalyticsFilters) => cohortFor(mixed, f, WINDOW).map((a) => a.id);
    expect(ids({ channel: 'ON_CAMPUS' })).toEqual(['a']);
    expect(ids({ channel: 'ALL', companyId: 'acme' })).toEqual(['a', 'b']);
    expect(ids({ channel: 'ALL', role: 'BACKEND' })).toEqual(['b', 'c']);
    expect(ids({ channel: 'OFF_CAMPUS', companyId: 'acme', role: 'backend' })).toEqual(['b']);
  });
});

describe('activity over time (FR-072)', () => {
  it('counts activity by when it happened, filling every day, with a month shown daily', () => {
    expect(bucketFor(WINDOW)).toBe('day');
    const apps = [
      app('1', [ev('APPLIED', '2026-09-20T10:00:00Z'), ev('ACKNOWLEDGED', '2026-10-05T10:00:00Z')]),
      app('2', [ev('APPLIED', '2026-09-20T15:00:00Z')]),
    ];
    const { bucket, points } = activitySeries(apps, ALL, WINDOW);
    expect(bucket).toBe('day');
    expect(points).toHaveLength(30);
    const byDay = Object.fromEntries(points.map((p) => [p.start.slice(0, 10), p]));
    expect(byDay['2026-09-20']).toMatchObject({ applied: 2, responses: 0 });
    // A reply this month to an application sent earlier still counts when the reply came.
    expect(byDay['2026-10-05']).toMatchObject({ applied: 0, responses: 1 });
    expect(byDay['2026-09-21']).toMatchObject({ applied: 0, responses: 0, interviews: 0 });
  });

  it('switches to weeks for a longer range, starting on Monday', () => {
    const long = { from: at('2026-07-17T00:00:00Z'), to: at('2026-10-16T00:00:00Z') };
    expect(bucketFor(long)).toBe('week');
    expect(bucketStart(at('2026-10-15T12:00:00Z'), 'week').toISOString()).toBe(
      '2026-10-12T00:00:00.000Z',
    );
    const { points } = activitySeries(
      [app('1', [ev('APPLIED', '2026-10-14T00:00:00Z')])],
      ALL,
      long,
    );
    expect(points.find((p) => p.start.startsWith('2026-10-12'))?.applied).toBe(1);
  });

  it('respects the filters, and leaves out what is outside the window', () => {
    const apps = [
      app('1', [ev('APPLIED', '2026-09-20T00:00:00Z')], { channel: 'ON_CAMPUS' }),
      app('2', [ev('APPLIED', '2026-08-01T00:00:00Z')]),
    ];
    const { points } = activitySeries(apps, { channel: 'OFF_CAMPUS' }, WINDOW);
    expect(points.reduce((n, p) => n + p.applied, 0)).toBe(0);
  });
});

describe('breakdowns and channel comparison', () => {
  const cohort = [
    app('1', [ev('APPLIED', '2026-09-20T00:00:00Z'), ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], {
      type: 'INTERNSHIP',
      companyId: 'a',
      companyName: 'Acme',
    }),
    app('2', [ev('APPLIED', '2026-09-20T00:00:00Z')], {
      type: 'INTERNSHIP',
      companyId: 'a',
      companyName: 'Acme',
    }),
    app('3', [ev('APPLIED', '2026-09-20T00:00:00Z'), ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], {
      type: 'FULL_TIME',
      companyId: 'b',
      companyName: 'Globex',
    }),
  ];

  it('groups response by company and by role type, busiest first', () => {
    const byCompany = breakdown(cohort, 'company');
    expect(byCompany[0]).toMatchObject({ label: 'Acme', applied: 2, responded: 1 });
    expect(byCompany[0]?.response.value).toBe(0.5);
    expect(breakdown(cohort, 'type').map((r) => r.label)).toEqual(['INTERNSHIP', 'FULL_TIME']);
  });

  it('compares on-campus and off-campus on the same footing', () => {
    const mixed = [
      app(
        'a',
        [ev('APPLIED', '2026-09-20T00:00:00Z'), ev('TECHNICAL_INTERVIEW', '2026-10-01T00:00:00Z')],
        { channel: 'ON_CAMPUS' },
      ),
      app('b', [ev('APPLIED', '2026-09-20T00:00:00Z')], { channel: 'OFF_CAMPUS' }),
      app('c', [ev('APPLIED', '2026-09-20T00:00:00Z')], { channel: 'OFF_CAMPUS' }),
    ];
    const [campus, off] = compareChannels(mixed, ALL, WINDOW);
    expect(campus?.metrics).toMatchObject({ applied: 1, interviews: 1 });
    expect(off?.metrics).toMatchObject({ applied: 2, interviews: 0 });
  });
});

describe('campus assessments (FR-071)', () => {
  const drive = (over: Partial<AnalyticsDrive> = {}): AnalyticsDrive => ({
    companyId: 'epsilon',
    title: 'Associate engineer',
    driveDate: at('2026-10-01T00:00:00Z'),
    stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'CLEARED' }],
    events: [
      { type: 'ONLINE_ASSESSMENT', attendance: 'ATTENDED', startsAt: at('2026-10-02T10:00:00Z') },
    ],
    applicationEvents: [
      ev('APPLIED', '2026-09-20T00:00:00Z'),
      ev('TECHNICAL_INTERVIEW', '2026-10-05T00:00:00Z'),
    ],
    ...over,
  });

  it('counts received, attempted and cleared, with participation and clearance rates', () => {
    const drives = [
      drive(),
      drive({
        companyId: 'zs',
        stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'NOT_CLEARED' }],
        applicationEvents: [],
      }),
      drive({
        companyId: 'ms',
        stages: [{ kind: 'ONLINE_ASSESSMENT', outcome: 'PENDING' }],
        events: [
          {
            type: 'ONLINE_ASSESSMENT',
            attendance: 'REGISTERED',
            startsAt: at('2026-10-20T10:00:00Z'),
          },
        ],
        driveDate: null,
        applicationEvents: [],
      }),
    ];
    const s = campusStats(drives, ALL, WINDOW);
    expect(s).toMatchObject({
      opportunities: 2,
      oasReceived: 2,
      oasAttempted: 2,
      oasCleared: 1,
      interviews: 1,
    });
    expect(s.participation.value).toBe(1);
    expect(s.clearance.value).toBe(0.5);
  });

  it('applies the company filter, and shows nothing for off-campus only', () => {
    const drives = [drive(), drive({ companyId: 'zs' })];
    expect(campusStats(drives, { channel: 'ALL', companyId: 'zs' }, WINDOW).opportunities).toBe(1);
    expect(campusStats(drives, { channel: 'OFF_CAMPUS' }, WINDOW).opportunities).toBe(0);
  });
});

describe('preparation activity', () => {
  it('sums study hours and finished tasks by week', () => {
    const weeks = preparationWeeks(
      {
        studySessions: [
          { startedAt: at('2026-10-05T10:00:00Z'), minutes: 90 },
          { startedAt: at('2026-10-07T10:00:00Z'), minutes: 60 },
          { startedAt: at('2026-10-14T10:00:00Z'), minutes: 45 },
          { startedAt: at('2026-08-01T10:00:00Z'), minutes: 600 }, // outside
        ],
        tasksCompleted: [{ completedAt: at('2026-10-06T10:00:00Z'), category: 'PREPARATION' }],
      },
      WINDOW,
    );
    const byWeek = Object.fromEntries(weeks.map((w) => [w.start.slice(0, 10), w]));
    expect(byWeek['2026-10-05']).toMatchObject({ hours: 2.5, tasksDone: 1 });
    expect(byWeek['2026-10-12']?.hours).toBe(0.8);
  });
});

describe('what the data is telling you (UI §29)', () => {
  function input(over: Partial<Parameters<typeof computeInsights>[0]>) {
    const cohort = over.cohort ?? [];
    const metrics = computeMetrics(cohort);
    return {
      now: NOW,
      cohort,
      metrics,
      funnel: computeFunnel(cohort),
      byType: breakdown(cohort, 'type'),
      channels: compareChannels(cohort, ALL, WINDOW),
      oa: campusStats([], ALL, WINDOW),
      allApplications: cohort,
      filters: ALL,
      studySessions: [],
      ...over,
    };
  }
  const sent = (n: number, extra: StageEvent[], over = {}, prefix = 'a') =>
    Array.from({ length: n }, (_, i) =>
      app(`${prefix}${i}`, [ev('APPLIED', '2026-09-20T00:00:00Z'), ...extra], over),
    );

  it('says what to wait for, rather than inventing a pattern, when there is too little data', () => {
    const insights = computeInsights(input({ cohort: sent(2, []) }));
    expect(insights).toHaveLength(1);
    expect(insights[0]?.id).toBe('not-enough-data');
    expect(insights[0]?.text).toContain('you have 2');
  });

  it('compares which kind of role gets answered more, with the numbers', () => {
    const cohort = [
      ...sent(4, [ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], { type: 'INTERNSHIP' }, 'i'),
      ...sent(1, [], { type: 'INTERNSHIP' }, 'j'),
      ...sent(5, [], { type: 'FULL_TIME' }, 'f'),
    ];
    const texts = computeInsights(input({ cohort })).map((i) => i.text);
    expect(
      texts.some((t) =>
        t.includes(
          'higher for internship roles (4 of 5, 80%) than for full time roles (0 of 5, 0%)',
        ),
      ),
    ).toBe(true);
  });

  it('stays quiet about role types when the gap is small or the groups are tiny', () => {
    const cohort = [
      ...sent(4, [ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], { type: 'INTERNSHIP' }, 'i'),
      ...sent(4, [ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], { type: 'FULL_TIME' }, 'f'),
    ];
    expect(computeInsights(input({ cohort })).some((i) => i.id === 'role-type-response')).toBe(
      false,
    );
    const tiny = [
      ...sent(2, [ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], { type: 'INTERNSHIP' }, 'i'),
      ...sent(2, [], { type: 'FULL_TIME' }, 'f'),
    ];
    expect(
      computeInsights(input({ cohort: tiny })).some((i) => i.id === 'role-type-response'),
    ).toBe(false);
  });

  it('names the biggest drop in the funnel', () => {
    const cohort = [
      ...sent(8, []),
      ...sent(2, [ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')], {}, 'r'),
    ];
    const drop = computeInsights(input({ cohort })).find((i) => i.id === 'biggest-drop');
    expect(drop?.text).toBe(
      'The biggest drop is between Applied and Shortlisted: 2 of 10 went on (20%).',
    );
  });

  it('reports the median reply time and the applications waiting longer than that', () => {
    const replied = [3, 5, 7].map((days, i) =>
      app(`r${i}`, [
        ev('APPLIED', '2026-09-20T00:00:00Z'),
        ev(
          'ACKNOWLEDGED',
          new Date(at('2026-09-20T00:00:00Z').getTime() + days * 86_400_000).toISOString(),
        ),
      ]),
    );
    const waiting = sent(2, [], {}, 'w'); // applied 25 days before NOW with no reply
    const insight = computeInsights(input({ cohort: [...replied, ...waiting] })).find(
      (i) => i.id === 'reply-time',
    );
    expect(insight?.text).toBe(
      'Companies that replied did so in a median of 5 days. 2 applications are older than that with no reply, which makes them worth a follow-up.',
    );
  });

  it('notes assessments that stall before an interview', () => {
    const cohort = [
      ...sent(3, [ev('OA_PPT', '2026-09-28T00:00:00Z')], {}, 's'),
      ...sent(
        1,
        [ev('OA_PPT', '2026-09-28T00:00:00Z'), ev('TECHNICAL_INTERVIEW', '2026-10-05T00:00:00Z')],
        {},
        'p',
      ),
    ];
    const stalled = computeInsights(input({ cohort })).find(
      (i) => i.id === 'stalled-at-assessment',
    );
    expect(stalled?.text).toBe(
      '3 of the 4 applications that reached the assessment stage have not gone on to an interview.',
    );
  });

  it('compares study time this fortnight with the last', () => {
    const sessions = [
      { startedAt: new Date(NOW.getTime() - 3 * 86_400_000), minutes: 180 },
      { startedAt: new Date(NOW.getTime() - 20 * 86_400_000), minutes: 60 },
    ];
    const study = computeInsights(input({ cohort: sent(6, []), studySessions: sessions })).find(
      (i) => i.id === 'study-time',
    );
    expect(study?.text).toBe(
      'You studied 3 h in the last two weeks, up from 1 h the fortnight before.',
    );
  });

  it('puts the evidence behind every observation, and never more than five', () => {
    const cohort = [
      ...sent(
        4,
        [ev('ACKNOWLEDGED', '2026-09-25T00:00:00Z')],
        { type: 'INTERNSHIP', channel: 'ON_CAMPUS' },
        'i',
      ),
      ...sent(5, [], { type: 'FULL_TIME' }, 'f'),
    ];
    const all = computeInsights(input({ cohort }));
    expect(all.length).toBeLessThanOrEqual(5);
    for (const insight of all) {
      expect(insight.evidence.length).toBeGreaterThan(0);
      expect(insight.text).toMatch(/\d/); // every one rests on a number
    }
  });
});
