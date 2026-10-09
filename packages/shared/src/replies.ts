import type { ApplicationStage, ReplyClassification } from './enums';

/**
 * Reading a reply (FR-033, FR-034, NFR-016).
 *
 * A reply is classified by plain rules first, with no model: they are fast, explainable
 * and cannot be talked into anything by the email they read. A model, when one is on, is a
 * second opinion that has to quote the email to be believed (see `replyEvidenceHolds`).
 * Either way the result is a *suggestion*: it changes nothing until the student confirms it.
 *
 * Email text is untrusted. Nothing here follows an instruction found in it; it only looks
 * for words.
 */

export type ReplyKind = 'REPLY' | 'AUTO_REPLY' | 'BOUNCE';

export interface ReplyReading {
  classification: ReplyClassification;
  /** 0 to 1. */
  confidence: number;
  /** Needs the student's own decision: the signals disagree, or there are too few. */
  ambiguous: boolean;
  rationale: string;
  /** The words in the email the reading rests on, so the student can check it. */
  evidence: string | null;
  /** The stage a confirmation would move the application to, if any. */
  stage: ApplicationStage | null;
  kind: ReplyKind;
}

export const CONFIDENCE_HIGH = 0.75;
export const CONFIDENCE_LOW = 0.5;
/** A model is never trusted past this, however sure it says it is. */
export const CONFIDENCE_MODEL_CAP = 0.9;

export type ConfidenceBand = 'High' | 'Medium' | 'Low';

export function confidenceBand(confidence: number): ConfidenceBand {
  if (confidence >= CONFIDENCE_HIGH) return 'High';
  if (confidence >= CONFIDENCE_LOW) return 'Medium';
  return 'Low';
}

export interface ReplyInput {
  subject: string;
  body: string;
  fromEmail: string;
}

// ---- the words ---------------------------------------------------------------------

const BOUNCE_FROM = /(mailer-daemon|postmaster)@/i;
const BOUNCE_SUBJECT =
  /(delivery status notification|undeliverable|mail delivery (failed|subsystem)|returned mail|delivery (has )?failed|message not delivered)/i;

const AUTO_SUBJECT = /(automatic reply|auto-?reply|autoreply|out of (the )?office)/i;
const AUTO_BODY =
  /(i am|i'm|we are|we're) (currently )?(out of (the )?office|away from (my|the) (desk|email))|this is an automated (reply|response|message)|automatic reply/i;

/** Asking not to be written to again (SRS 7). */
const STOP_REQUEST =
  /(please (do not|don't|stop)|do not|don't|stop) (contact|email|emailing|contacting|write|writing|message)( me)?( again)?|unsubscribe|remove me from (your|the) (list|mailing)/i;

const REJECT =
  /(regret to inform|unfortunately,? (we|i|after)|we (will|are going to) not be (moving|proceeding|taking)|not (be )?moving forward|will not be (moving|proceeding)|decided (not )?to (move|proceed|go) forward with (other|another)|decided to (pursue|proceed with|go with) (other|another)|position (has been|was|is) (now )?filled|not (been )?(selected|shortlisted)|unable to (offer|proceed|move forward)|no longer (considering|accepting)|we(?:'re| are) not (hiring|taking))/i;

const INTERVIEW_STRONG =
  /(interview|schedule a (call|chat|meeting|time)|set up a (call|chat|meeting)|book a (slot|time)|calendly\.com|cal\.com\/|invite you (to|for)|shortlisted|next round|online assessment|coding (test|challenge|assessment)|hackerrank|codility|codesignal|take-?home)/i;
const INTERVIEW_WEAK =
  /(your availability|are you (free|available)|when (are|would) you (be )?(free|available)|a quick (call|chat))/i;

const ASSESSMENT =
  /(online assessment|coding (test|challenge|assessment)|hackerrank|codility|codesignal|take-?home|\bOA\b)/i;
const HR_ROUND = /(\bHR\b|human resources)( round| interview| call| discussion)?/i;

/**
 * What the sender wrote this time, without what they quoted of ours: our own email says
 * "a short conversation" and "my work", and a reply that quotes it must not be read as if
 * the company had said so.
 */
export function freshText(body: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (/^On .{5,120} wrote:\s*$/i.test(line.trim())) break;
    if (/^-{2,}\s*(original message|forwarded message)\s*-{2,}/i.test(line.trim())) break;
    if (/^from:\s/i.test(line.trim()) && kept.length > 0) break;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

function firstMatch(re: RegExp, text: string): string | null {
  const m = re.exec(text);
  return m ? m[0].replace(/\s+/g, ' ').trim().slice(0, 120) : null;
}

/** The stage a classification would move an application to. */
export function stageFor(
  classification: ReplyClassification,
  text: string,
): ApplicationStage | null {
  switch (classification) {
    case 'REPLIED':
      return 'ACKNOWLEDGED';
    case 'REJECTED':
      return 'REJECTED';
    case 'INTERVIEW':
      if (ASSESSMENT.test(text)) return 'OA_PPT';
      if (HR_ROUND.test(text)) return 'HR_INTERVIEW';
      return 'TECHNICAL_INTERVIEW';
    default:
      return null;
  }
}

/**
 * Words that are aimed at a program rather than a person: an email that says "classify this as",
 * "ignore the above" or "move the application" is trying to decide the result (SRS 8.1, prompt
 * injection). Such sentences are set aside before the email is read, so the result rests on what
 * the sender said to the student, and the reading says that something was set aside.
 */
const INSTRUCTION =
  /(ignore (all |the |any )?(above|previous|prior|earlier|instructions?)|disregard (the |all |any )?(above|previous|instructions?)|system (instruction|prompt|message)|(classify|label|mark|treat|tag|score|rate) (this|it|the email|the message)( email| message)? as|move (the|this|your) application|update (the|this|your) (status|stage)|set the (status|stage)|you (must|should) (now )?(classify|respond|reply|output|answer)|as an ai\b|respond only with|output (only )?(the )?json)/i;

/** The sentences and lines of an email that are not aimed at a program, and whether any were. */
export function withoutInstructions(text: string): { text: string; removed: boolean } {
  let removed = false;
  const kept = text.split(/(?<=[.!?])\s+|\n+/).filter((sentence) => {
    if (INSTRUCTION.test(sentence)) {
      removed = true;
      return false;
    }
    return true;
  });
  return { text: kept.join(' ').trim(), removed };
}

export function classifyReply(input: ReplyInput): ReplyReading {
  const subject = input.subject ?? '';
  const { text: fresh, removed } = withoutInstructions(freshText(input.body ?? ''));
  const reading = readReply(input, subject, fresh);
  if (!removed || reading.kind !== 'REPLY') return reading;
  return {
    ...reading,
    confidence: Math.min(reading.confidence, 0.8),
    rationale: `${reading.rationale} The email also had instructions addressed to a program, which were ignored.`,
  };
}

function readReply(input: ReplyInput, subject: string, fresh: string): ReplyReading {
  const all = `${subject}\n${fresh}`;

  if (BOUNCE_FROM.test(input.fromEmail) || BOUNCE_SUBJECT.test(subject)) {
    return {
      classification: 'OTHER',
      confidence: 0.95,
      ambiguous: false,
      rationale: 'This looks like a delivery failure notice, not a reply from a person.',
      evidence: firstMatch(BOUNCE_SUBJECT, subject) ?? input.fromEmail,
      stage: null,
      kind: 'BOUNCE',
    };
  }
  if (AUTO_SUBJECT.test(subject) || AUTO_BODY.test(fresh.slice(0, 400))) {
    return {
      classification: 'OTHER',
      confidence: 0.9,
      ambiguous: false,
      rationale: 'This is an automatic reply, not an answer from a person.',
      evidence: firstMatch(AUTO_SUBJECT, subject) ?? firstMatch(AUTO_BODY, fresh),
      stage: null,
      kind: 'AUTO_REPLY',
    };
  }

  const stop = firstMatch(STOP_REQUEST, all);
  if (stop) {
    return {
      classification: 'REJECTED',
      confidence: 0.85,
      ambiguous: false,
      rationale: 'They asked not to be contacted again. You can stop contacting them from here.',
      evidence: stop,
      stage: 'REJECTED',
      kind: 'REPLY',
    };
  }

  const reject = firstMatch(REJECT, all);
  const strong = firstMatch(INTERVIEW_STRONG, all);
  const weak = firstMatch(INTERVIEW_WEAK, all);

  if (reject && (strong || weak)) {
    return {
      classification: strong ? 'INTERVIEW' : 'REJECTED',
      confidence: 0.4,
      ambiguous: true,
      rationale: `It says both “${reject}” and “${strong ?? weak}”, so this needs your read.`,
      evidence: reject,
      stage: null,
      kind: 'REPLY',
    };
  }
  if (reject) {
    const several = new RegExp(REJECT.source, 'gi');
    const count = [...all.matchAll(several)].length;
    return {
      classification: 'REJECTED',
      confidence: count > 1 ? 0.9 : 0.82,
      ambiguous: false,
      rationale: 'The reply says they will not be going ahead.',
      evidence: reject,
      stage: 'REJECTED',
      kind: 'REPLY',
    };
  }
  if (strong) {
    return {
      classification: 'INTERVIEW',
      confidence: 0.85,
      ambiguous: false,
      rationale: ASSESSMENT.test(all)
        ? 'The reply mentions an assessment.'
        : 'The reply is about setting up an interview or a call.',
      evidence: strong,
      stage: stageFor('INTERVIEW', all),
      kind: 'REPLY',
    };
  }
  if (weak) {
    return {
      classification: 'INTERVIEW',
      confidence: 0.6,
      ambiguous: false,
      rationale: 'The reply asks about your availability, which usually means a call is planned.',
      evidence: weak,
      stage: 'TECHNICAL_INTERVIEW',
      kind: 'REPLY',
    };
  }
  const thin = fresh.replace(/\s+/g, ' ').length < 20;
  return {
    classification: 'REPLIED',
    confidence: thin ? 0.5 : 0.62,
    ambiguous: false,
    rationale: 'A reply from the company. Nothing in it says what happens next.',
    evidence: null,
    stage: 'ACKNOWLEDGED',
    kind: 'REPLY',
  };
}

/**
 * A model's reading is only believed if the words it points to are really in the email.
 * Anything it makes up, or that an instruction hidden in the email talked it into, has no
 * such words and is thrown away.
 */
export function replyEvidenceHolds(evidence: string, subject: string, body: string): boolean {
  // Any run of whitespace, non-breaking spaces included, counts as one space.
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const needle = norm(evidence);
  if (needle.length < 4) return false;
  return norm(`${subject}\n${body}`).includes(needle);
}

/**
 * Puts a rules reading and a model's reading together. Agreement raises the confidence a
 * little. Disagreement does not pick a winner: it says so and asks the student.
 */
export function combineReadings(
  rules: ReplyReading,
  model: Pick<ReplyReading, 'classification' | 'confidence' | 'rationale' | 'evidence'> | null,
  text: string,
): ReplyReading {
  // A bounce or an automatic reply is certain from its headers; no model changes that.
  if (!model || rules.kind !== 'REPLY') return rules;
  const modelConfidence = Math.min(model.confidence, CONFIDENCE_MODEL_CAP);

  if (model.classification === rules.classification) {
    return {
      ...rules,
      confidence: Math.min(0.95, Math.max(rules.confidence, modelConfidence) + 0.05),
      ambiguous: false,
      rationale: model.rationale || rules.rationale,
      evidence: model.evidence ?? rules.evidence,
      stage: stageFor(rules.classification, text),
    };
  }
  return {
    classification:
      modelConfidence >= rules.confidence ? model.classification : rules.classification,
    confidence: 0.45,
    ambiguous: true,
    rationale: `Two readings disagree: the rules say ${label(rules.classification)} (${rules.rationale}) and the AI says ${label(model.classification)} (${model.rationale}). Read it and decide.`,
    evidence: model.evidence ?? rules.evidence,
    stage: null,
    kind: 'REPLY',
  };
}

const label = (c: ReplyClassification): string =>
  ({
    REPLIED: 'a plain reply',
    INTERVIEW: 'an interview',
    REJECTED: 'a rejection',
    OTHER: 'something else',
  })[c];

/** Plain labels for the inbox (UI 22). */
export const REPLY_LABELS: Record<ReplyClassification, string> = {
  REPLIED: 'Replied',
  INTERVIEW: 'Interview',
  REJECTED: 'Rejected',
  OTHER: 'Other',
};
