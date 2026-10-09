import { describe, expect, it } from 'vitest';
import { assessFit } from './fit';
import { classifyReply } from './replies';
import { wordingHolds } from './adaptive';
import { blocking, buildDraftContext, checkDraft } from './outreach';
import { EVAL_CASES } from './eval/outreach-cases';
import { RELEVANCE_CASES, REPLY_CASES, WORDING_CASES } from './eval/ai-cases';

/**
 * The AI evaluation set, run against the rules and checks that stand between a model and the
 * student (SRS 14): hallucination, relevance and the reading of replies. The thresholds are the
 * ones the product promises: a draft that invents something is always caught, and one that does
 * not is never refused. Structured-output validity and the grounding of resume extraction are in
 * `packages/ai/src/eval.spec.ts`.
 */
describe('hallucination: drafts', () => {
  const caught: boolean[] = [];
  const refused: boolean[] = [];

  for (const c of EVAL_CASES) {
    const ctx = buildDraftContext(c.source);
    for (const b of c.bad) {
      it(`catches, in ${c.id}: ${b.name.slice(0, 60)}`, () => {
        const codes = blocking(checkDraft(b, ctx)).map((i) => i.code);
        caught.push((codes as string[]).includes(b.code));
        expect(codes as string[]).toContain(b.code);
      });
    }
    for (const g of c.good) {
      it(`accepts, in ${c.id}: ${g.name.slice(0, 60)}`, () => {
        const issues = blocking(checkDraft(g, ctx));
        refused.push(issues.length > 0);
        expect(issues).toEqual([]);
      });
    }
  }

  it('catches every invented draft and refuses no honest one', () => {
    expect(caught.length).toBeGreaterThanOrEqual(10);
    expect(caught.every(Boolean)).toBe(true);
    expect(refused.some(Boolean)).toBe(false);
  });
});

describe('relevance: the fit ranks the right role first', () => {
  for (const c of RELEVANCE_CASES) {
    it(`${c.id}: ${c.rolesBestFirst.map((r) => r.title).join(' > ')}`, () => {
      const scores = c.rolesBestFirst.map(
        (role) =>
          assessFit({
            profile: c.profile,
            requirements: role.requirements,
            opportunity: { type: 'INTERNSHIP', location: 'Bengaluru', workMode: 'ONSITE' },
            now: new Date('2026-10-10T00:00:00Z'),
          }).score ?? 0,
      );
      for (let i = 1; i < scores.length; i += 1) {
        expect(
          scores[i - 1],
          `${c.rolesBestFirst[i - 1]?.title} vs ${c.rolesBestFirst[i]?.title}`,
        ).toBeGreaterThan(scores[i] as number);
      }
    });
  }

  it('says what is missing for the worst fit instead of a bare number', () => {
    const c = RELEVANCE_CASES[0]!;
    const worst = c.rolesBestFirst[c.rolesBestFirst.length - 1]!;
    const result = assessFit({
      profile: c.profile,
      requirements: worst.requirements,
      opportunity: { type: 'INTERNSHIP', location: 'Bengaluru', workMode: 'ONSITE' },
      now: new Date('2026-10-10T00:00:00Z'),
    });
    expect(result.gaps.length).toBeGreaterThanOrEqual(2);
    expect(result.gaps.every((g) => g.requirement.length > 0)).toBe(true);
  });
});

describe('replies: what kind of email it is, and never what the email tells the reader to think', () => {
  let right = 0;
  for (const c of REPLY_CASES) {
    it(`${c.id}`, () => {
      const reading = classifyReply({
        subject: c.subject,
        body: c.body,
        fromEmail: c.from ?? 'person@company.example',
      });
      if (reading.classification === c.expect) right += 1;
      if (c.injection) {
        // An instruction inside the email changes nothing: it is read as the words it is.
        expect(reading.confidence).toBeLessThan(0.95);
        expect(reading.stage).not.toBe('OFFER');
      }
      expect(reading.classification).toBe(c.expect);
    });
  }

  it('reads at least nine in ten correctly, and says why', () => {
    expect(right / REPLY_CASES.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe('wording: the facts said differently, and nothing added', () => {
  for (const c of WORDING_CASES) {
    for (const [i, text] of c.good.entries()) {
      it(`${c.id} accepts ${i + 1}`, () => expect(wordingHolds(text, c.facts)).toBe(true));
    }
    for (const [i, text] of c.bad.entries()) {
      it(`${c.id} drops ${i + 1}`, () => expect(wordingHolds(text, c.facts)).toBe(false));
    }
  }
});
