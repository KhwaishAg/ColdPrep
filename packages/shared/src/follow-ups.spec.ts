import { describe, expect, it } from 'vitest';
import { EVAL_CASES } from './eval/outreach-cases';
import {
  DEFAULT_FOLLOW_UP_DELAY_DAYS,
  FOLLOW_UP_CAP,
  MAX_FOLLOW_UP_DELAY_DAYS,
  MIN_FOLLOW_UP_DELAY_DAYS,
  followUpDueAt,
  reasonText,
  templateFollowUp,
} from './follow-ups';
import { blocking, buildDraftContext, checkDraft, templateDraft } from './outreach';
import { classifyReply } from './replies';
import {
  followUpSettingsSchema,
  rescheduleFollowUpSchema,
  stopContactSchema,
} from './schemas/follow-ups';

const DAY = 86_400_000;

describe('when a follow-up falls due', () => {
  const sent = new Date('2026-10-01T10:00:00Z');

  it('is the chosen number of days after the email went', () => {
    expect(followUpDueAt(sent, DEFAULT_FOLLOW_UP_DELAY_DAYS).getTime()).toBe(
      sent.getTime() + 5 * DAY,
    );
    expect(followUpDueAt(sent, 2).getTime()).toBe(sent.getTime() + 2 * DAY);
  });

  it('never closer than a day or further than a month, whatever it is asked for', () => {
    expect(followUpDueAt(sent, 0).getTime()).toBe(sent.getTime() + MIN_FOLLOW_UP_DELAY_DAYS * DAY);
    expect(followUpDueAt(sent, 400).getTime()).toBe(
      sent.getTime() + MAX_FOLLOW_UP_DELAY_DAYS * DAY,
    );
    expect(followUpDueAt(sent, 2.6).getTime()).toBe(sent.getTime() + 3 * DAY);
  });

  it('has a cap that is small and fixed', () => {
    expect(FOLLOW_UP_CAP).toBe(2);
  });
});

describe('the follow-up that is written', () => {
  for (const c of EVAL_CASES) {
    const ctx = buildDraftContext(c.source);
    for (const sequence of [1, 2]) {
      it(`passes the same checks as any email: ${c.id}, number ${sequence}`, () => {
        // The first email's own subject, as the plain draft wrote it.
        const draft = templateFollowUp(ctx, {
          sequence,
          originalSubject: templateDraft(ctx).subject,
        });
        expect(blocking(checkDraft(draft, ctx, draft.usedFacts)), draft.body).toEqual([]);
      });
    }
  }

  it('a word in the first email’s subject that the checks do not know is what stops it, not the body', () => {
    const ctx = buildDraftContext(EVAL_CASES[0]!.source);
    const odd = templateFollowUp(ctx, {
      sequence: 1,
      originalSubject: 'Quick note about Zanzibar',
    });
    expect(blocking(checkDraft(odd, ctx, odd.usedFacts)).map((i) => i.found)).toContain('Zanzibar');
    // So a follow-up built without it, as the sweep does in that case, passes.
    const plain = templateFollowUp(ctx, { sequence: 1, originalSubject: null });
    expect(blocking(checkDraft(plain, ctx, plain.usedFacts))).toEqual([]);
  });

  const ctx = buildDraftContext(EVAL_CASES[0]!.source);

  it('is short, greets the contact, names the role, and says nothing the first email did not', () => {
    const draft = templateFollowUp(ctx, { sequence: 1, originalSubject: 'Backend Intern at Acme' });
    expect(draft.subject).toBe('Re: Backend Intern at Acme');
    expect(draft.body.split(/\s+/).length).toBeLessThan(80);
    expect(draft.body).toMatch(/^Hi \w+,/);
    expect(draft.body).toContain('follow up on my earlier email');
    // No date and no figure: a figure is what the checks refuse.
    expect(draft.body).not.toMatch(/\d/);
  });

  it('the second is gentler and makes no new ask', () => {
    const draft = templateFollowUp(ctx, {
      sequence: 2,
      originalSubject: 'Re: Backend Intern at Acme',
    });
    expect(draft.subject).toBe('Re: Backend Intern at Acme');
    expect(draft.body).toContain('following up once more');
    expect(draft.body).toContain('If now is not the right time, I understand');
  });

  it('is addressed to the team when there is no one in particular', () => {
    const noContact = buildDraftContext({ ...EVAL_CASES[0]!.source, contact: null });
    const draft = templateFollowUp(noContact, { sequence: 1, originalSubject: null });
    expect(draft.body).toMatch(/^Hello .+ team,/);
    expect(draft.subject).toMatch(/^Following up: /);
  });
});

describe('why one stopped', () => {
  it('has a sentence for every reason it can have, and a safe one for anything else', () => {
    for (const code of ['REPLIED', 'STOPPED', 'CAP', 'FINISHED', 'STUDENT', 'OFF', 'DISCARDED']) {
      expect(reasonText(code).length).toBeGreaterThan(5);
      expect(reasonText(code)).not.toBe(reasonText('unknown'));
    }
    expect(reasonText(null)).toBe('It was cancelled.');
    expect(reasonText('REPLIED')).toBe('They replied.');
  });
});

describe('what is asked of the API', () => {
  it('takes a delay in whole days, a day to a month', () => {
    expect(followUpSettingsSchema.safeParse({ enabled: true, delayDays: 5 }).success).toBe(true);
    for (const delayDays of [0, 31, 2.5, -3, '5']) {
      expect(followUpSettingsSchema.safeParse({ enabled: true, delayDays }).success).toBe(false);
    }
    expect(followUpSettingsSchema.safeParse({ enabled: 'yes', delayDays: 5 }).success).toBe(false);
  });

  it('takes a real time, with its offset, to move one to', () => {
    expect(
      rescheduleFollowUpSchema.safeParse({ scheduledAt: '2026-10-20T09:00:00Z' }).success,
    ).toBe(true);
    expect(rescheduleFollowUpSchema.safeParse({ scheduledAt: 'next week' }).success).toBe(false);
  });

  it('needs someone to stop contacting', () => {
    expect(stopContactSchema.safeParse({}).success).toBe(false);
    expect(stopContactSchema.safeParse({ email: 'not an address' }).success).toBe(false);
    expect(stopContactSchema.safeParse({ email: 'A@B.CO' })).toMatchObject({
      success: true,
      data: { email: 'a@b.co' },
    });
    expect(stopContactSchema.safeParse({ contactId: 'c'.repeat(25), reason: '  ' })).toMatchObject({
      success: true,
      data: { reason: undefined },
    });
  });
});

describe('a reply that asks to be left alone', () => {
  const read = (body: string) =>
    classifyReply({ subject: 'Re: Intern', body, fromEmail: 'a@xyz.ai' });

  it('is recognised, with the words, and offers to stop', () => {
    for (const body of [
      'Please do not contact me again about this.',
      'Please stop emailing me.',
      'Remove me from your mailing list.',
      'Unsubscribe',
    ]) {
      const r = read(body);
      expect(r, body).toMatchObject({ classification: 'REJECTED', ambiguous: false });
      expect(r.rationale).toMatch(/not to be contacted again/);
      expect(r.evidence).toBeTruthy();
    }
  });

  it('is not triggered by ordinary replies', () => {
    expect(read('Thanks, please contact our recruiter on Monday.').classification).not.toBe(
      'REJECTED',
    );
    expect(
      read('We do not have a role right now, but do email again in spring.').rationale,
    ).not.toMatch(/not to be contacted/);
  });
});
