import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';
import { detail } from './support/outreach-fixtures';

const API = new URL(process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000').origin;

/**
 * Step 4.3 through the UI (FR-028, FR-043, SRS 7, SRS 8.1).
 *
 * The reasons a follow-up is stopped, and the cap, are tested against the database in the API
 * suite. These serve the screens what the API would answer and check what the student sees,
 * and what the screen asks of the API: nothing sends, a follow-up is a draft to read, a
 * cancelled one cannot be sent, and stopping someone says what it does first.
 */
test.describe('follow-ups and stopping contact', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Follow Student');
    await page.getByLabel('Email').fill(`e2e-fu-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  const apiRoute = (page: Page, path: string, handler: Parameters<Page['route']>[1]) =>
    page.route((url) => url.origin === API && url.pathname === path, handler);

  const inboxStatus = {
    canRead: true,
    account: {
      id: 'acct-1',
      provider: 'GOOGLE',
      accountEmail: 'asha@example.com',
      lastSyncedAt: '2026-10-08T10:00:00.000Z',
      lastError: null,
      lastErrorAt: null,
    },
    sendAccount: null,
    expired: null,
    pending: 0,
  };

  const row = (over: Record<string, unknown> = {}) => ({
    id: 'f1',
    status: 'SCHEDULED',
    sequenceNumber: 1,
    scheduledAt: '2026-10-05T09:00:00.000Z',
    overdue: true,
    reason: null,
    sentAt: null,
    draftOutreachId: null,
    company: { id: 'c1', name: 'XYZ AI' },
    contact: { id: 't1', name: 'Rahul Sharma' },
    role: 'ML Engineering Intern',
    original: {
      id: 'o1',
      subject: 'ML Engineering Intern at XYZ AI',
      sentAt: '2026-09-30T09:00:00.000Z',
    },
    applicationId: 'a1',
    ...over,
  });

  async function serveFollowUps(page: Page, list: Record<string, unknown>) {
    const calls: { method: string; path: string; body: unknown }[] = [];
    await apiRoute(page, '/inbox/status', (r) => r.fulfill({ json: inboxStatus }));
    await apiRoute(page, '/inbox', (r) =>
      r.fulfill({
        json: {
          tab: new URL(r.request().url()).searchParams.get('tab') ?? 'all',
          counts: { all: 0, replies: 0, interviews: 0, followups: 2 },
          threads: [],
        },
      }),
    );
    await apiRoute(page, '/follow-ups', (r) => r.fulfill({ json: list }));
    await page.route(
      (url) =>
        url.origin === API && /^\/follow-ups\/[^/]+(\/(cancel|prepare))?$/.test(url.pathname),
      (r) => {
        const req = r.request();
        calls.push({
          method: req.method(),
          path: new URL(req.url()).pathname,
          body: req.postData() ? req.postDataJSON() : null,
        });
        return r.fulfill({
          json: req.url().endsWith('/prepare') ? { outreachId: 'draft-9' } : { ok: true },
        });
      },
    );
    return calls;
  }

  const two = () => ({
    waiting: [
      row(),
      row({
        id: 'f2',
        overdue: false,
        sequenceNumber: 2,
        scheduledAt: '2026-10-20T09:00:00.000Z',
        draftOutreachId: 'draft-2',
        company: { id: 'c2', name: 'Epsilon' },
        contact: null,
        role: null,
      }),
    ],
    overdue: 1,
    recent: [
      row({
        id: 'f3',
        status: 'CANCELLED',
        overdue: false,
        reason: 'They replied.',
        scheduledAt: '2026-09-28T09:00:00.000Z',
      }),
    ],
    cap: 2,
  });

  // ---- the Follow-ups tab ----------------------------------------------------------------

  test('the tab lists what is overdue and what is coming, with a way to read each, and says nothing is sent', async ({
    page,
  }) => {
    await serveFollowUps(page, two());
    await page.goto('/inbox?tab=followups');
    await expect(page.getByRole('tab', { name: /Follow-ups/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByRole('tab', { name: /Follow-ups/ })).toContainText('2');
    const waiting = page.getByRole('region', { name: 'Waiting' });
    await expect(waiting).toContainText('ColdPrep never sends one for you');
    await expect(waiting).toContainText('Follow up with Rahul Sharma');
    await expect(waiting).toContainText('Follow up with the Epsilon team');
    await expect(waiting.getByText('Overdue', { exact: true })).toBeVisible();
    await expect(waiting.getByText('Scheduled', { exact: true })).toBeVisible();
    // The one with a draft is read; the one without is written first.
    await expect(waiting.getByRole('button', { name: 'Write it now' })).toHaveCount(1);
    await expect(waiting.getByRole('button', { name: 'Review and send' })).toHaveCount(1);
    const earlier = page.getByRole('region', { name: 'Earlier' });
    await expect(earlier).toContainText('They replied.');
    await expect(earlier.getByText('Cancelled', { exact: true })).toBeVisible();
    await expect(earlier.getByRole('button')).toHaveCount(0);
  });

  test('"Write it now" writes the draft and opens it', async ({ page }) => {
    const calls = await serveFollowUps(page, two());
    await page.goto('/inbox?tab=followups');
    await page.getByRole('button', { name: 'Write it now' }).click();
    await expect(page).toHaveURL(/\/off-campus\/outreach\/draft-9$/);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/follow-ups/f1/prepare' });
  });

  test('"Review and send" opens the draft that is already written, without writing another', async ({
    page,
  }) => {
    const calls = await serveFollowUps(page, two());
    await page.goto('/inbox?tab=followups');
    await page.getByRole('button', { name: 'Review and send' }).click();
    await expect(page).toHaveURL(/\/off-campus\/outreach\/draft-2$/);
    expect(calls).toEqual([]);
  });

  test('a follow-up can be moved to another day, and cancelled, and says it sent nothing', async ({
    page,
  }) => {
    const calls = await serveFollowUps(page, two());
    await page.goto('/inbox?tab=followups');
    const first = page
      .getByRole('region', { name: 'Waiting' })
      .getByRole('button', { name: 'Change date' })
      .first();
    await first.click();
    await page.getByLabel('New date').first().fill('2026-10-25');
    await page.getByRole('button', { name: 'Save date' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/follow-ups/f1' });
    expect(new Date((calls[0]?.body as { scheduledAt: string }).scheduledAt).getFullYear()).toBe(
      2026,
    );

    await page.getByRole('button', { name: 'Cancel follow-up' }).first().click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1]).toMatchObject({ method: 'POST', path: '/follow-ups/f1/cancel' });
    await expect(page.getByText('Follow-up cancelled. Nothing was sent.')).toBeVisible();
  });

  test('says why a follow-up could not be written, in the server’s words', async ({ page }) => {
    await serveFollowUps(page, two());
    await apiRoute(page, '/follow-ups/f1/prepare', (r) =>
      r.fulfill({
        status: 409,
        json: {
          statusCode: 409,
          code: 'CONFLICT',
          message: 'That follow-up is not needed. They replied.',
          correlationId: 'c',
          timestamp: '2026-10-09T00:00:00.000Z',
        },
      }),
    );
    await page.goto('/inbox?tab=followups');
    await page.getByRole('button', { name: 'Write it now' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'That follow-up is not needed. They replied.' }),
    ).toBeVisible();
  });

  test('with nothing waiting, says how follow-ups come about', async ({ page }) => {
    await serveFollowUps(page, { waiting: [], overdue: 0, recent: [], cap: 2 });
    await page.goto('/inbox?tab=followups');
    await expect(page.getByText('No follow-ups waiting.')).toBeVisible();
    await expect(page.getByText('ColdPrep schedules a follow-up a few days on.')).toBeVisible();
  });

  // ---- in the composer -----------------------------------------------------------------------

  async function serveDetail(page: Page, data: unknown) {
    await apiRoute(page, '/outreach/draft-1', (r) => r.fulfill({ json: data }));
    const calls: { method: string; path: string; body: unknown }[] = [];
    await apiRoute(page, '/stop-contacts', (r) => {
      calls.push({ method: 'POST', path: '/stop-contacts', body: r.request().postDataJSON() });
      return r.fulfill({ status: 201, json: { id: 's1', cancelledFollowUps: 1 } });
    });
    return calls;
  }

  const follows = (over: Record<string, unknown> = {}) => ({
    id: 'f1',
    sequenceNumber: 1,
    status: 'SCHEDULED',
    scheduledAt: '2026-10-20T09:00:00.000Z',
    cancelReason: null,
    followUpOutreachId: null,
    ...over,
  });

  test('a sent email lists the follow-ups after it, and what can be done with the waiting one', async ({
    page,
  }) => {
    await serveDetail(
      page,
      detail({
        status: 'SENT',
        sentAt: '2026-10-07T11:00:00.000Z',
        followUps: [
          follows(),
          follows({ id: 'f0', sequenceNumber: 2, status: 'CANCELLED', cancelReason: 'REPLIED' }),
        ],
      }),
    );
    await page.goto('/off-campus/outreach/draft-1');
    const panel = page.getByRole('region', { name: 'Follow-ups' });
    await expect(panel).toContainText('Follow-up 1 · due');
    await expect(panel.getByRole('button', { name: 'Write it now' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Change date' })).toBeVisible();
    await expect(panel).toContainText('They replied.');
  });

  test('a sent email with none says why, and where to change it', async ({ page }) => {
    await serveDetail(page, detail({ status: 'SENT', sentAt: '2026-10-07T11:00:00.000Z' }));
    await page.goto('/off-campus/outreach/draft-1');
    const panel = page.getByRole('region', { name: 'Follow-ups' });
    await expect(panel).toContainText('No follow-up is scheduled.');
    await expect(panel.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings?section=follow-ups',
    );
  });

  test('a follow-up is edited by hand and goes only when confirmed, in the same conversation', async ({
    page,
  }) => {
    await serveDetail(
      page,
      detail({
        followUpOfId: 'o1',
        followUpOf: { id: 'o1', subject: 'ML Engineering Intern at XYZ AI' },
        asFollowUp: {
          id: 'f1',
          status: 'SCHEDULED',
          sequenceNumber: 1,
          scheduledAt: '2026-10-20T09:00:00.000Z',
          cancelReason: null,
        },
        send: {
          available: true,
          reason: null,
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
      }),
    );
    await page.goto('/off-campus/outreach/draft-1');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Follow-up to Rahul Sharma',
    );
    // Writing it again as a first email would undo it.
    await expect(page.getByRole('button', { name: 'Write again' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Plain draft' })).toHaveCount(0);
    const panel = page.getByRole('region', { name: 'Follow-up' });
    await expect(panel).toContainText('Follow-up 1 to');
    await expect(
      panel.getByRole('link', { name: /ML Engineering Intern at XYZ AI/ }),
    ).toHaveAttribute('href', '/off-campus/outreach/o1');
    await expect(panel).toContainText('only when you confirm it');
    await expect(page.getByRole('button', { name: 'Send email' })).toBeEnabled();
  });

  test('a cancelled follow-up says so and cannot be sent', async ({ page }) => {
    await serveDetail(
      page,
      detail({
        followUpOfId: 'o1',
        followUpOf: { id: 'o1', subject: 'ML Engineering Intern at XYZ AI' },
        asFollowUp: {
          id: 'f1',
          status: 'CANCELLED',
          sequenceNumber: 1,
          scheduledAt: '2026-10-20T09:00:00.000Z',
          cancelReason: 'REPLIED',
        },
        send: {
          available: false,
          reason: 'This follow-up was cancelled. They replied.',
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
      }),
    );
    await page.goto('/off-campus/outreach/draft-1');
    await expect(page.getByRole('region', { name: 'Follow-up' }).getByRole('alert')).toContainText(
      'This follow-up was cancelled. They replied. It cannot be sent.',
    );
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText('They replied.');
  });

  // ---- stop contacting (SRS 7) ---------------------------------------------------------------

  test('stopping someone says what it does first, and only then does it', async ({ page }) => {
    const calls = await serveDetail(page, detail());
    await page.goto('/off-campus/outreach/draft-1');
    await page.getByRole('button', { name: 'Stop contacting Rahul Sharma' }).click();
    const recipient = page.getByRole('region', { name: 'Recipient' });
    await expect(recipient).toContainText('will not send anything to Rahul Sharma again');
    await expect(recipient).toContainText('cancel the follow-ups waiting for them');
    expect(calls).toHaveLength(0);
    await recipient.getByRole('button', { name: 'Stop contacting', exact: true }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.body).toEqual({ contactId: 't1' });
    await expect(page.getByText('Stopped. 1 follow-up was cancelled.')).toBeVisible();
  });

  test('someone already stopped is shown as that, cannot be written to, and links to undo it', async ({
    page,
  }) => {
    await serveDetail(
      page,
      detail({
        stopped: true,
        send: {
          available: false,
          reason:
            'You asked ColdPrep to stop contacting this person, so nothing is sent to them. You can allow it again in Settings.',
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
      }),
    );
    await page.goto('/off-campus/outreach/draft-1');
    const recipient = page.getByRole('region', { name: 'Recipient' });
    await expect(recipient).toContainText('You asked ColdPrep to stop contacting Rahul Sharma.');
    await expect(
      recipient.getByRole('link', { name: 'Allow it again in Settings' }),
    ).toHaveAttribute('href', '/settings?section=follow-ups');
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
    await expect(page.getByRole('button', { name: /Stop contacting Rahul/ })).toHaveCount(0);
  });

  test('a reply can be answered with stopping the sender, from the inbox', async ({ page }) => {
    const calls: unknown[] = [];
    await apiRoute(page, '/inbox/messages/m1', (r) =>
      r.fulfill({
        json: {
          id: 'm1',
          subject: 'Re: Intern',
          company: { id: 'c1', name: 'XYZ AI' },
          application: null,
          candidates: [],
          suggestion: null,
          messages: [
            {
              id: 'm1',
              direction: 'INBOUND',
              subject: 'Re: Intern',
              fromEmail: 'priya@xyz.ai',
              fromName: 'Priya Nair',
              toEmails: ['asha@example.com'],
              bodyText: 'Please do not contact me again.',
              sentAt: '2026-10-08T09:24:00.000Z',
              matchedBy: 'THREAD',
              isDemo: false,
            },
          ],
        },
      }),
    );
    await apiRoute(page, '/stop-contacts', (r) => {
      calls.push(r.request().postDataJSON());
      return r.fulfill({ status: 201, json: { id: 's1', cancelledFollowUps: 0 } });
    });
    await page.goto('/inbox/m1');
    await page.getByRole('button', { name: 'Stop contacting Priya Nair' }).click();
    await page.getByRole('button', { name: 'Stop contacting', exact: true }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).toEqual({ email: 'priya@xyz.ai' });
    await expect(page.getByText('You asked ColdPrep to stop contacting Priya Nair.')).toBeVisible();
  });

  // ---- Settings ---------------------------------------------------------------------------------

  test('Settings sets the delay and the switch, and says nothing is ever sent for you', async ({
    page,
  }) => {
    let saved: Record<string, unknown> | null = null;
    await apiRoute(page, '/follow-ups/settings', (r) => {
      if (r.request().method() === 'PUT') {
        saved = r.request().postDataJSON() as Record<string, unknown>;
        return r.fulfill({ json: { enabled: false, delayDays: 7, cap: 2, cancelled: 3 } });
      }
      return r.fulfill({ json: { enabled: true, delayDays: 5, cap: 2 } });
    });
    await apiRoute(page, '/stop-contacts', (r) => r.fulfill({ json: [] }));
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Follow-ups' });
    await expect(section).toContainText('ColdPrep never sends a follow-up for you.');
    await expect(section).toContainText('at most 2 to one person');
    await expect(section.getByLabel('Follow up after')).toHaveValue('5');
    await expect(section.getByRole('button', { name: 'Save' })).toBeDisabled();

    await section.getByLabel('Follow up after').fill('0');
    await section.getByRole('button', { name: 'Save' }).click();
    await expect(section).toContainText('Use a whole number of days, from 1 to 30.');
    expect(saved).toBeNull();

    await section.getByLabel('Follow up after').fill('7');
    await section.getByLabel('Schedule a follow-up when I send an email').click();
    await section.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => saved).not.toBeNull();
    expect(saved).toEqual({ enabled: false, delayDays: 7 });
    await expect(page.getByText('Follow-ups are off. 3 waiting were cancelled.')).toBeVisible();
  });

  test('Settings lists who is not to be contacted, and can allow them again', async ({ page }) => {
    await apiRoute(page, '/follow-ups/settings', (r) =>
      r.fulfill({ json: { enabled: true, delayDays: 5, cap: 2 } }),
    );
    let deleted = 0;
    await apiRoute(page, '/stop-contacts', (r) =>
      r.fulfill({
        json: [
          {
            id: 's1',
            email: 'priya@xyz.ai',
            reason: 'Asked me to stop',
            createdAt: '2026-10-08T09:00:00.000Z',
            contact: { id: 't1', name: 'Priya Nair', company: { name: 'XYZ AI' } },
          },
        ],
      }),
    );
    await apiRoute(page, '/stop-contacts/s1', (r) => {
      deleted += 1;
      return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Follow-ups' });
    await expect(section).toContainText('Priya Nair · XYZ AI');
    await expect(section).toContainText('priya@xyz.ai · Asked me to stop');
    await section.getByRole('button', { name: 'Allow again' }).click();
    await expect(page.getByText('Allowed again')).toBeVisible();
    expect(deleted).toBe(1);
  });

  test('an empty list says how someone gets on it', async ({ page }) => {
    await apiRoute(page, '/follow-ups/settings', (r) =>
      r.fulfill({ json: { enabled: true, delayDays: 5, cap: 2 } }),
    );
    await apiRoute(page, '/stop-contacts', (r) => r.fulfill({ json: [] }));
    await page.goto('/settings');
    await expect(page.getByText('No one is on the list.')).toBeVisible();
    await expect(page.getByText('use “Stop contacting”')).toBeVisible();
  });
});
