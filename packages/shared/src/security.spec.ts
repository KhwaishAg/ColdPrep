import { describe, expect, it } from 'vitest';
import {
  SIGN_IN_FAILURE_LIMIT,
  SIGN_IN_FAILURE_WINDOW_MS,
  passwordProblem,
  signInPause,
} from './passwords';
import { USER_JOB_LIMITS, jobQuota, QUEUE_NAMES } from './queues';
import { fileRisk } from './attachments';
import { DELETE_CONFIRMATION, deleteAccountSchema } from './privacy';

describe('passwords (SRS 8.1: account takeover)', () => {
  it('refuses one that is too short, or one of the commonest, in any case or spacing', () => {
    expect(passwordProblem('short')).toMatch(/at least 8/);
    for (const common of [
      'password123',
      'Password123',
      'QWERTY123',
      'pass word 123',
      '12345678',
      'iloveyou',
    ]) {
      expect(passwordProblem(common), common).toMatch(/most common/);
    }
  });

  it('refuses one made of a single character, or of the person’s own name or email', () => {
    expect(passwordProblem('aaaaaaaaaa')).toMatch(/repeated/);
    expect(passwordProblem('khwaish-forever', { name: 'Khwaish Agarwala' })).toBeNull();
    expect(passwordProblem('agarwala2026!', { name: 'Khwaish Agarwala' })).toBeNull();
    expect(passwordProblem('khwaishagarwala1', { name: 'Khwaish Agarwala' })).toMatch(
      /name or email/,
    );
    expect(passwordProblem('my-asha.rao-pass', { email: 'asha.rao@example.com' })).toMatch(
      /name or email/,
    );
  });

  it('does not match on a short fragment, and accepts a long unusual one', () => {
    expect(passwordProblem('al-mountain-lake-quiet', { name: 'Al' })).toBeNull();
    expect(passwordProblem('a-long-and-unusual-passphrase')).toBeNull();
  });
});

describe('pausing sign-in for one account', () => {
  const now = new Date('2026-10-10T10:00:00.000Z');
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  it('does nothing below the limit', () => {
    const failures = Array.from({ length: SIGN_IN_FAILURE_LIMIT - 1 }, () => ago(1));
    expect(signInPause(failures, now)).toEqual({ paused: false, retryAfterSeconds: 0 });
  });

  it('pauses at the limit, until the failure that crossed it leaves the window', () => {
    const failures = Array.from({ length: SIGN_IN_FAILURE_LIMIT }, (_, i) => ago(10 - i * 0.5));
    const pause = signInPause(failures, now);
    expect(pause.paused).toBe(true);
    // The tenth most recent failure is the oldest: 10 minutes ago, so five more minutes.
    expect(pause.retryAfterSeconds).toBe(300);
  });

  it('ignores failures outside the window, so an old run does not count', () => {
    const old = Array.from(
      { length: 30 },
      () => new Date(now.getTime() - SIGN_IN_FAILURE_WINDOW_MS - 1000),
    );
    expect(signInPause(old, now).paused).toBe(false);
  });

  it('is free again once enough of the failures have aged out', () => {
    const failures = [
      ...Array.from({ length: 4 }, () => ago(20)),
      ...Array.from({ length: SIGN_IN_FAILURE_LIMIT - 5 }, () => ago(2)),
    ];
    expect(signInPause(failures, now).paused).toBe(false);
  });
});

describe('limits on expensive queues (SRS 8.2)', () => {
  const now = new Date('2026-10-10T10:00:00.000Z');
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
  const limit = USER_JOB_LIMITS[QUEUE_NAMES.ai]!;

  it('allows what a person would do, and has no limit on other queues', () => {
    expect(
      jobQuota(
        'ai',
        Array.from({ length: limit.perHour - 1 }, () => at(5)),
        now,
      ).allowed,
    ).toBe(true);
    expect(
      jobQuota(
        'mail-send',
        Array.from({ length: 500 }, () => at(1)),
        now,
      ).allowed,
    ).toBe(true);
  });

  it('turns away the request past the hourly limit, and says when a place frees up', () => {
    const requests = Array.from({ length: limit.perHour }, (_, i) => at(50 - i));
    const quota = jobQuota('ai', requests, now);
    expect(quota.allowed).toBe(false);
    // The oldest request is 50 minutes old, so ten minutes until it leaves the hour.
    expect(quota.retryAfterSeconds).toBe(600);
    expect(quota.message).toBe(
      `You have reached the limit of ${limit.perHour} AI requests this hour. It frees up in about 10 minutes.`,
    );
  });

  it('has a daily limit too, which the hourly one does not hide', () => {
    const spread = Array.from({ length: limit.perDay }, (_, i) => at(120 + i * 5));
    const quota = jobQuota('ai', spread, now);
    expect(quota.allowed).toBe(false);
    expect(quota.message).toMatch(/limit of 150 AI requests today/);
  });

  it('does not count requests older than a day', () => {
    expect(
      jobQuota(
        'ai',
        Array.from({ length: 500 }, () => at(60 * 25)),
        now,
      ).allowed,
    ).toBe(true);
  });
});

describe('what is inside an upload (SRS 7)', () => {
  it('flags a PDF that runs scripts, launches programs or carries files', () => {
    for (const name of [
      '/JavaScript',
      '/JS',
      '/Launch',
      '/EmbeddedFile',
      '/RichMedia',
      '/SubmitForm',
    ]) {
      expect(fileRisk(Buffer.from(`%PDF-1.7 << ${name} (x) >>`), 'pdf'), name).toMatch(
        /scripts or embedded/,
      );
    }
  });

  it('does not flag an ordinary PDF, or a name that only starts the same way', () => {
    expect(
      fileRisk(Buffer.from('%PDF-1.7 << /Type /Page /OpenAction [0 /Fit] /JSON >>'), 'pdf'),
    ).toBeNull();
    expect(fileRisk(Buffer.from('%PDF-1.7 << /JavaScriptX >>'), 'pdf')).toBeNull();
  });

  it('flags a Word file with macros or ActiveX, and not a plain one', () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
    expect(
      fileRisk(Buffer.concat([zip, Buffer.from('word/document.xml word/vbaProject.bin')]), 'docx'),
    ).toMatch(/macros/);
    expect(
      fileRisk(
        Buffer.concat([zip, Buffer.from('word/document.xml word/activeX/activeX1.xml')]),
        'docx',
      ),
    ).toMatch(/controls/);
    expect(
      fileRisk(Buffer.concat([zip, Buffer.from('word/document.xml word/styles.xml')]), 'docx'),
    ).toBeNull();
  });

  it('leaves images alone', () => {
    expect(fileRisk(Buffer.from('anything /JavaScript'), 'png')).toBeNull();
  });
});

describe('deleting an account', () => {
  it('needs the password and the exact words, whatever their case or spacing', () => {
    expect(
      deleteAccountSchema.safeParse({ password: 'x', confirmation: DELETE_CONFIRMATION }).success,
    ).toBe(true);
    expect(
      deleteAccountSchema.safeParse({ password: 'x', confirmation: '  DELETE My Account ' })
        .success,
    ).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: 'x', confirmation: 'delete' }).success).toBe(
      false,
    );
    expect(
      deleteAccountSchema.safeParse({ password: '', confirmation: DELETE_CONFIRMATION }).success,
    ).toBe(false);
    expect(deleteAccountSchema.safeParse({ confirmation: DELETE_CONFIRMATION }).success).toBe(
      false,
    );
  });
});
